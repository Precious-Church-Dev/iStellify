import { cookies } from 'next/headers';
import { query, transaction } from '@/lib/db.mjs';
import { audit, digest, HttpError, requireUser, sameOrigin, token } from '@/lib/security';
import {
  driveConfigured,
  driveToken,
  legacyNotesDriveConfigured,
  notesDriveFolder,
} from '@/lib/drive-storage';
import { builtInCard, childCard } from '@/lib/card-block-storage';
import { localClock } from '@/lib/cards';
import { acceptsAttachment, imageEvidence, uploadDestinationKey } from '@/lib/upload-destinations';
import { beginDriveUpload, driveUploadProgress, type DriveProgress } from '@/lib/resumable-drive';
import {
  attachmentMime,
  boundedBody,
  chunkRange,
  UploadError,
  UPLOAD_CHUNK_BYTES,
  validateUploadSize,
  uploadLimit,
  uploadSizeLabel,
} from '@/lib/upload-policy';

export const runtime = 'nodejs';

function failure(error: unknown) {
  return Response.json(
    { error: error instanceof Error ? error.message : 'Upload failed.' },
    { status: error instanceof HttpError || error instanceof UploadError ? error.status : 503 },
  );
}

async function userForUpload(req: Request) {
  sameOrigin(req);
  const user = await requireUser();
  const session = (await cookies()).get('istelli_session')?.value;
  if (session)
    await query('UPDATE sessions SET last_active=now() WHERE token_hash=$1', [digest(session)]);
  return user;
}

async function authorizeSubject(actor: string, subject: string) {
  if (actor === subject) return;
  const result = await query('SELECT 1 FROM guardian_links WHERE guardian_id=$1 AND child_id=$2', [
    actor,
    subject,
  ]);
  if (!result.rows.length) throw new HttpError(403, 'Guardian access required.');
}

async function policyFor(actor: string, subject: string, habit: string) {
  await authorizeSubject(actor, subject);
  if (!acceptsAttachment(habit)) throw new HttpError(400, 'This card does not accept attachments.');
  const member = (
    await query('SELECT pcm,name,timezone,tag FROM members WHERE id=$1 AND active=true', [subject])
  ).rows[0];
  if (!member) throw new HttpError(404, 'Member is unavailable.');
  let card = habit;
  if (builtInCard(habit)) {
    if (member.tag === 'StelliKids' && !childCard(habit))
      throw new HttpError(403, 'This card is unavailable for children.');
  } else {
    const commitment = await query(
      'SELECT 1 FROM commitments WHERE id=$1 AND member_id=$2 AND archived=false',
      [habit, subject],
    );
    if (!commitment.rows.length) throw new HttpError(404, 'This card is unavailable.');
    card = 'StelliLife';
  }
  const configured = (
    await query('SELECT value FROM settings WHERE key=$1', [uploadDestinationKey(card)])
  ).rows[0]?.value;
  const drive = Boolean(
    driveConfigured() &&
    (configured?.folderId || (card === 'iNote' && legacyNotesDriveConfigured())),
  );
  return {
    member,
    card,
    folderId: configured?.folderId,
    maxFileBytes: uploadLimit(card, configured?.maxFileBytes),
    drive,
  };
}

export async function GET(req: Request) {
  try {
    const actor = await requireUser();
    const params = new URL(req.url).searchParams;
    const policy = await policyFor(
      actor.id,
      params.get('subject') || actor.id,
      params.get('habit') || '',
    );
    // Members get only their effective allowance, never folder destinations or admin configuration.
    return Response.json({
      maxFileBytes: policy.drive ? policy.maxFileBytes : 2_000_000,
      drive: policy.drive,
    });
  } catch (error) {
    return failure(error);
  }
}

async function acquire(id: string, actor: string) {
  const lease = token();
  const result = await query(
    `UPDATE attachment_uploads SET lease_token=$3,lease_until=now()+interval '90 seconds'
     WHERE id=$1 AND actor_id=$2 AND expires_at>now() AND drive_session IS NOT NULL
       AND (lease_until IS NULL OR lease_until<now()) RETURNING *`,
    [id, actor, lease],
  );
  const upload = result.rows[0];
  if (!upload) {
    const exists = await query(
      'SELECT 1 FROM attachment_uploads WHERE id=$1 AND actor_id=$2 AND expires_at>now()',
      [id, actor],
    );
    throw new HttpError(
      exists.rows.length ? 409 : 404,
      exists.rows.length ? 'Upload is busy. Please retry.' : 'Upload unavailable or expired.',
    );
  }
  return upload;
}

async function release(upload: any) {
  await query(
    'UPDATE attachment_uploads SET lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2',
    [upload.id, upload.lease_token],
  );
}

async function recordProgress(upload: any, progress: DriveProgress) {
  return transaction(async (db: any) => {
    const locked = (
      await db.query('SELECT * FROM attachment_uploads WHERE id=$1 FOR UPDATE', [upload.id])
    ).rows[0];
    if (locked?.lease_token !== upload.lease_token)
      throw new HttpError(409, 'Upload is busy. Please retry.');
    if (progress.file && !locked.completed_at) {
      await db.query(
        `INSERT INTO attachments(id,owner_id,name,mime,body,upload_habit,drive_file_id,drive_file_name,drive_web_view_link)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          upload.id,
          upload.owner_id,
          upload.name,
          upload.mime,
          Buffer.alloc(0),
          upload.upload_habit,
          progress.file.id,
          progress.file.name,
          progress.file.webViewLink || null,
        ],
      );
      await audit(upload.actor_id, 'attachment.upload', upload.id, {}, db);
    }
    await db.query(
      `UPDATE attachment_uploads SET received_bytes=$2,completed_at=CASE WHEN $3 THEN COALESCE(completed_at,now()) ELSE completed_at END WHERE id=$1`,
      [upload.id, progress.received, Boolean(progress.file)],
    );
    return {
      uploadId: upload.id,
      received: progress.received,
      ...(progress.file ? { id: upload.id, name: progress.file.name } : {}),
    };
  });
}

async function savedResult(upload: any) {
  if (!upload.completed_at) return null;
  return {
    uploadId: upload.id,
    received: Number(upload.total_bytes),
    id: upload.id,
    name: upload.drive_name,
  };
}

export async function POST(req: Request) {
  let upload: any;
  try {
    const actor = await userForUpload(req);
    let body;
    const encoded = await boundedBody(req, 4096);
    try {
      body = JSON.parse(new TextDecoder().decode(encoded));
    } catch {
      throw new HttpError(400, 'Invalid upload request.');
    }
    if (!body || typeof body !== 'object') throw new HttpError(400, 'Invalid upload request.');
    if (body.action === 'status') {
      upload = await acquire(String(body.uploadId || ''), actor.id);
      await authorizeSubject(actor.id, upload.owner_id);
      const saved = await savedResult(upload);
      if (saved) return Response.json(saved);
      const progress = await driveUploadProgress(
        await driveToken(),
        upload.drive_session,
        Number(upload.total_bytes),
        upload.mime,
      );
      return Response.json(await recordProgress(upload, progress));
    }
    if (body.action !== 'start' || typeof body.habit !== 'string')
      throw new HttpError(400, 'Choose a supported attachment card.');
    validateUploadSize(body.size);
    if (
      typeof body.header !== 'string' ||
      body.header.length > 44 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(body.header)
    )
      throw new HttpError(400, 'Invalid file header.');
    const mime = attachmentMime(Buffer.from(body.header, 'base64'));
    const subject = String(body.subject || actor.id);
    const policy = await policyFor(actor.id, subject, body.habit);
    const { member, card } = policy;
    if (body.size > policy.maxFileBytes)
      throw new HttpError(
        413,
        `Maximum file size is ${uploadSizeLabel(policy.maxFileBytes)} for this card.`,
      );
    if (card === 'iTithes' && !mime.startsWith('image/'))
      throw new HttpError(400, 'Choose an image of the digital transaction.');
    if (imageEvidence(card) && !mime.startsWith('image/'))
      throw new HttpError(400, 'Choose a PNG, JPEG, WEBP or HEIC image.');
    if (
      !policy.folderId &&
      !(card === 'iNote' && mime.startsWith('image/') && legacyNotesDriveConfigured())
    )
      throw new HttpError(
        503,
        'Large uploads require a configured church Google Drive destination.',
      );
    const day = localClock(new Date(), member.timezone).day;
    const folder = policy.folderId || (await notesDriveFolder(day.slice(0, 4)));
    const id = token();
    const name = String(body.name || 'notes')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 120);
    const last = String(member.name)
      .trim()
      .split(/\s+/)
      .at(-1)
      ?.replace(/[^a-zA-Z0-9_-]/g, '_');
    const ext = (
      {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/webp': 'webp',
        'image/heic': 'heic',
        'application/pdf': 'pdf',
      } as Record<string, string>
    )[mime];
    const driveName =
      [
        day,
        member.pcm,
        card === 'iNote' ? last : undefined,
        card,
        card === 'iNote' ? undefined : id.slice(0, 8),
      ]
        .filter(Boolean)
        .join('_') +
      '.' +
      ext;
    // Reserve a daily slot before starting Drive; parallel starts cannot exceed the limit.
    await transaction(async (db: any) => {
      await db.query('SELECT id FROM members WHERE id=$1 FOR UPDATE', [subject]);
      const count = (
        await db.query(
          `SELECT (SELECT count(*) FROM attachments WHERE owner_id=$1 AND created_at>now()-interval '1 day')+
         (SELECT count(*) FROM attachment_uploads WHERE owner_id=$1 AND completed_at IS NULL AND expires_at>now()) AS n`,
          [subject],
        )
      ).rows[0].n;
      if (Number(count) >= 20) throw new HttpError(429, 'Daily upload limit reached.');
      await db.query(
        'INSERT INTO attachment_uploads(id,actor_id,owner_id,name,mime,total_bytes,drive_name,upload_habit) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [id, actor.id, subject, name, mime, body.size, driveName, body.habit],
      );
    });
    try {
      const location = await beginDriveUpload(
        await driveToken(),
        folder,
        driveName,
        mime,
        body.size,
      );
      await query('UPDATE attachment_uploads SET drive_session=$2 WHERE id=$1', [id, location]);
    } catch (error) {
      await query('DELETE FROM attachment_uploads WHERE id=$1', [id]);
      throw error;
    }
    return Response.json({ uploadId: id, received: 0, chunkSize: UPLOAD_CHUNK_BYTES });
  } catch (error) {
    return failure(error);
  } finally {
    if (upload) await release(upload);
  }
}

export async function PUT(req: Request) {
  let upload: any;
  try {
    const actor = await userForUpload(req);
    const id = new URL(req.url).searchParams.get('id') || '';
    // Read at most one bounded chunk, even if Content-Length is absent or forged.
    const body = await boundedBody(req, UPLOAD_CHUNK_BYTES);
    upload = await acquire(id, actor.id);
    await authorizeSubject(actor.id, upload.owner_id);
    const saved = await savedResult(upload);
    if (saved) return Response.json(saved);
    const total = Number(upload.total_bytes);
    const range = chunkRange(req.headers.get('content-range'), total);
    if (body.byteLength !== range.length)
      throw new HttpError(400, 'Chunk size does not match its range.');
    if (range.start !== Number(upload.received_bytes))
      throw new HttpError(409, 'Check upload progress before retrying.');
    if (range.start === 0 && attachmentMime(body.subarray(0, 32)) !== upload.mime)
      throw new HttpError(400, 'The file does not match its upload header.');
    const progress = await driveUploadProgress(
      await driveToken(),
      upload.drive_session,
      total,
      upload.mime,
      { ...range, body },
    );
    return Response.json(await recordProgress(upload, progress));
  } catch (error) {
    return failure(error);
  } finally {
    if (upload) await release(upload);
  }
}

export async function DELETE(req: Request) {
  try {
    const actor = await userForUpload(req);
    const id = new URL(req.url).searchParams.get('id') || '';
    const result = await query(
      `UPDATE attachment_uploads SET expires_at=now(),drive_session=NULL
       WHERE id=$1 AND actor_id=$2 AND completed_at IS NULL
         AND (lease_until IS NULL OR lease_until<now()) RETURNING id`,
      [id, actor.id],
    );
    if (!result.rows.length)
      throw new HttpError(409, 'Upload is finishing or busy. Please retry shortly.');
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
