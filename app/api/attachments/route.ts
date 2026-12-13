import { activityCheckAccess, checkActivitySection, inActivityGroup } from '@/lib/stelli-check';
import { checkMemberships } from '@/lib/stelli-check-service';
import { cardAttachmentIds } from '@/lib/card-attachments';
import {
  legacyNotesDriveConfigured,
  saveDriveAttachment,
  saveDriveNotes,
  driveToken,
} from '@/lib/drive-storage';
import { builtInCard, childCard } from '@/lib/card-block-storage';
import { acceptsAttachment, uploadDestinationKey } from '@/lib/upload-destinations';
import { localClock } from '@/lib/cards';
import { query, transaction } from '@/lib/db.mjs';
import { audit, HttpError, memberships, requireUser, sameOrigin, token } from '@/lib/security';
import { canFinance, canReview } from '@/lib/domain';
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const u = await requireUser();
    if (Number(req.headers.get('content-length') || 0) > 10_600_000)
      throw new HttpError(413, 'Maximum file size is 10 MB.');
    const f = await req.formData(),
      file = f.get('file'),
      subject = String(f.get('subject') || u.id),
      habit = String(f.get('habit') || '');
    if (!acceptsAttachment(habit)) throw new HttpError(400, 'This card does not accept attachments.');
    if (subject !== u.id) {
      const g = await query('SELECT 1 FROM guardian_links WHERE guardian_id=$1 AND child_id=$2', [
        u.id,
        subject,
      ]);
      if (!g.rows.length) throw new HttpError(403, 'Guardian access required.');
    }
    if (!(file instanceof File) || file.size === 0 || file.size > 10_485_760)
      throw new HttpError(400, 'Choose an image or PDF under 10 MB.');
    const bytes = Buffer.from(await file.arrayBuffer());
    let mime = '';
    if (bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) mime = 'image/png';
    if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) mime = 'image/jpeg';
    if (bytes.subarray(0, 5).toString() === '%PDF-') mime = 'application/pdf';
    if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP')
      mime = 'image/webp';
    if (
      bytes.subarray(4, 8).toString() === 'ftyp' &&
      /heic|heix|hevc|hevx|mif1/.test(bytes.subarray(8, 32).toString())
    )
      mime = 'image/heic';
    if (!mime) throw new HttpError(400, 'Only PNG, JPEG, WEBP, HEIC and PDF files are accepted.');
    const recent = await query(
      `SELECT (SELECT count(*) FROM attachments WHERE owner_id=$1 AND created_at>now()-interval '1 day')+
       (SELECT count(*) FROM attachment_uploads WHERE owner_id=$1 AND completed_at IS NULL AND expires_at>now()) AS n`,
      [subject],
    );
    if (Number(recent.rows[0].n) >= 20) throw new HttpError(429, 'Daily upload limit reached.');
    const id = token();
    const member = (
      await query('SELECT pcm,name,timezone,tag FROM members WHERE id=$1 AND active=true', [
        subject,
      ])
    ).rows[0];
    if (!member) throw new HttpError(404, 'Member is unavailable.');
    let card = '';
    if (habit && builtInCard(habit)) {
      if (member.tag === 'StelliKids' && !childCard(habit))
        throw new HttpError(403, 'This card is unavailable for children.');
      card = habit;
    } else if (habit) {
      const result = await query(
        'SELECT id FROM commitments WHERE id=$1 AND member_id=$2 AND archived=false',
        [habit, subject],
      );
      if (!result.rows.length) throw new HttpError(404, 'This card is unavailable.');
      card = 'StelliLife';
    }
    const destination = card
      ? (await query('SELECT value FROM settings WHERE key=$1', [uploadDestinationKey(card)]))
          .rows[0]?.value?.folderId
      : undefined;
    let drive: { id: string; name: string; webViewLink: string } | undefined;
    if (
      destination ||
      (card === 'iNote' && mime.startsWith('image/') && legacyNotesDriveConfigured())
    ) {
      const day = localClock(new Date(), member.timezone).day;
      const ext = (
        {
          'image/png': 'png',
          'image/jpeg': 'jpg',
          'image/webp': 'webp',
          'image/heic': 'heic',
          'application/pdf': 'pdf',
        } as Record<string, string>
      )[mime];
      const last = String(member.name)
        .trim()
        .split(/\s+/)
        .at(-1)
        ?.replace(/[^a-zA-Z0-9_-]/g, '_');
      const name =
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
      drive = destination
        ? await saveDriveAttachment(bytes, mime, name, destination)
        : await saveDriveNotes(bytes, mime, name, day.slice(0, 4));
    }
    if (!drive && file.size > 2_000_000)
      throw new HttpError(
        503,
        'Files above 2 MB require a configured church Google Drive destination.',
      );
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
        'INSERT INTO attachments(id,owner_id,name,mime,body,upload_habit,drive_file_id,drive_file_name,drive_web_view_link) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          id,
          subject,
          file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120),
          mime,
          drive ? Buffer.alloc(0) : bytes,
          habit || null,
          drive?.id ?? null,
          drive?.name ?? null,
          drive?.webViewLink ?? null,
        ],
      );
      await audit(u.id, 'attachment.upload', id, {}, db);
    });
    return Response.json({
      id,
      name: drive?.name || file.name,
      webViewLink: drive?.webViewLink || null,
    });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'Upload failed.' },
      { status: e instanceof HttpError ? e.status : 400 },
    );
  }
}
export async function GET(req: Request) {
  try {
    const u = await requireUser();
    const params = new URL(req.url).searchParams;
    const id = params.get('id');
    const metadata = params.get('metadata') === 'true';
    const r = await query(
      `SELECT a.id,a.owner_id,a.log_id,a.name,a.mime,a.drive_file_id${metadata ? '' : ',a.body'},
        l.member_id,l.habit,l.group_ids,l.care_tithe_group_id,l.data,l.status,l.removed,
        (SELECT code FROM groups WHERE id=l.care_tithe_group_id) AS care_tithe_group_code
        FROM attachments a LEFT JOIN logs l ON l.id=a.log_id WHERE a.id=$1`,
      [id],
    );
    const a = r.rows[0];
    if (!a) throw new HttpError(404, 'File not found.');
    const g = await query('SELECT 1 FROM guardian_links WHERE guardian_id=$1 AND child_id=$2', [
      u.id,
      a.owner_id,
    ]);
    if (a.owner_id !== u.id && !g.rows.length) {
      const scope = a.log_id ? await memberships(u.id) : [];
      let allowed = false;
      if (a.log_id && !a.removed && a.status !== 'draft' && cardAttachmentIds(a.data).includes(a.id)) {
        allowed = a.habit === 'iTithes' ? canFinance(u, scope, a as any)
          : ['iNote', 'iSpeak'].includes(String(a.habit)) && canReview(u, scope, a as any);
        const section = checkActivitySection(String(a.habit));
        if (!allowed && section) {
          const groups = (await checkMemberships({ query }, [a.owner_id])).get(a.owner_id) ?? [];
          allowed = groups.some((group) => inActivityGroup(group, section, a.group_ids) &&
            activityCheckAccess(u, scope, a.owner_id, groups, section, group, false).view);
        }
      }
      if (!allowed) throw new HttpError(403, 'This attachment is private.');
    }
    if (metadata) return Response.json({ name: a.name, mime: a.mime }, { headers: { 'Cache-Control': 'no-store' } });
    const inline = params.get('preview') === 'true' && (a.mime.startsWith('image/') || a.mime === 'application/pdf');
    let body: BodyInit = new Uint8Array(a.body as Buffer);
    const downloadHeaders: Record<string, string> = {};
    if (a.drive_file_id) {
      const r = await fetch(
        'https://www.googleapis.com/drive/v3/files/' +
          encodeURIComponent(a.drive_file_id) +
          '?alt=media&supportsAllDrives=true',
        {
          headers: {
            Authorization: 'Bearer ' + (await driveToken()),
            ...(req.headers.get('range') ? { Range: req.headers.get('range')! } : {}),
          },
        },
      );
      if (r.status === 416)
        return new Response(null, {
          status: 416,
          headers: { 'Content-Range': r.headers.get('content-range') || 'bytes */*' },
        });
      if (!r.ok) throw new HttpError(503, 'Drive file is temporarily unavailable.');
      if (!r.body) throw new HttpError(503, 'Drive file is temporarily unavailable.');
      body = r.body;
      for (const name of ['content-length', 'content-range', 'accept-ranges']) {
        const value = r.headers.get(name);
        if (value) downloadHeaders[name] = value;
      }
    }
    return new Response(body, {
      status: downloadHeaders['content-range'] ? 206 : 200,
      headers: {
        ...downloadHeaders,
        'Content-Type': inline ? a.mime : 'application/octet-stream',
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${a.name}"`,
        'Content-Security-Policy': inline && a.mime === 'application/pdf' ? "frame-ancestors 'self'" : "sandbox",
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'File unavailable.' },
      { status: e instanceof HttpError ? e.status : 400 },
    );
  }
}
