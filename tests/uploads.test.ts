import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  attachmentMime,
  boundedBody,
  chunkRange,
  MAX_DRIVE_UPLOAD_BYTES,
  UPLOAD_CHUNK_BYTES,
  validateUploadSize,
  uploadLimit,
  ATTACHMENT_MAX_BYTES,
} from '../lib/upload-policy.ts';
import { beginDriveUpload, driveUploadProgress } from '../lib/resumable-drive.ts';

test('Drive uploads accept exactly 10 GB and reject oversized or invalid sizes', () => {
  validateUploadSize(MAX_DRIVE_UPLOAD_BYTES);
  validateUploadSize(5_000_000_000);
  for (const size of [MAX_DRIVE_UPLOAD_BYTES + 1, 0, -1, 1.5, NaN, Infinity, '100'])
    assert.throws(() => validateUploadSize(size));
});

test('per-card defaults and configured limits stay separate', () => {
  assert.equal(uploadLimit('iNote'), MAX_DRIVE_UPLOAD_BYTES);
  assert.equal(uploadLimit('iSpeak'), ATTACHMENT_MAX_BYTES);
  assert.equal(uploadLimit('iSpeak', 1_000_000_000), 1_000_000_000);
  assert.equal(uploadLimit('iNote', 50_000_000), 50_000_000);
  assert.equal(uploadLimit('StelliLife', Infinity), ATTACHMENT_MAX_BYTES);
  assert.equal(uploadLimit('iTithes', '10000000000'), ATTACHMENT_MAX_BYTES);
});

test('chunk ranges support offsets beyond 32 bits and enforce bounded, aligned chunks', () => {
  const start = UPLOAD_CHUNK_BYTES * 600;
  assert.equal(
    chunkRange(
      `bytes ${start}-${start + UPLOAD_CHUNK_BYTES - 1}/${MAX_DRIVE_UPLOAD_BYTES}`,
      MAX_DRIVE_UPLOAD_BYTES,
    ).start,
    start,
  );
  assert.equal(
    chunkRange(
      `bytes ${MAX_DRIVE_UPLOAD_BYTES - 127}-${MAX_DRIVE_UPLOAD_BYTES - 1}/${MAX_DRIVE_UPLOAD_BYTES}`,
      MAX_DRIVE_UPLOAD_BYTES,
    ).length,
    127,
  );
  for (const range of [
    null,
    'bytes 0-0/5',
    `bytes 0-${UPLOAD_CHUNK_BYTES}/${MAX_DRIVE_UPLOAD_BYTES}`,
    `bytes 0-22/${MAX_DRIVE_UPLOAD_BYTES}`,
    `bytes 9-2/${MAX_DRIVE_UPLOAD_BYTES}`,
    `bytes 0-${MAX_DRIVE_UPLOAD_BYTES}/${MAX_DRIVE_UPLOAD_BYTES}`,
  ])
    assert.throws(() => chunkRange(range, MAX_DRIVE_UPLOAD_BYTES));
});

test('body cap works without Content-Length and cancels an oversized stream', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(33));
    },
    cancel() {
      cancelled = true;
    },
  });
  const req = new Request('https://example.test', {
    method: 'POST',
    body,
    duplex: 'half',
  } as RequestInit);
  await assert.rejects(boundedBody(req, 32), /too large/);
  assert.equal(cancelled, true);
  assert.equal(
    (
      await boundedBody(
        new Request('https://example.test', { method: 'POST', body: '%PDF-test' }),
        32,
      )
    ).length,
    9,
  );
});

test('file signatures reject renamed unsupported files', () => {
  assert.equal(attachmentMime(new Uint8Array([0xff, 0xd8, 0xff])), 'image/jpeg');
  assert.equal(attachmentMime(new TextEncoder().encode('%PDF-1.7')), 'application/pdf');
  assert.throws(() => attachmentMime(new TextEncoder().encode('not an image')));
});

test('Drive upload uses a resumable 10 GB session and recovers acknowledged progress', async (t) => {
  const responses = [
    new Response(null, {
      status: 200,
      headers: { Location: 'https://www.googleapis.com/upload/session' },
    }),
    new Response(null, { status: 308, headers: { Range: `bytes=0-${UPLOAD_CHUNK_BYTES - 1}` } }),
    Response.json({
      id: 'drive-file',
      name: 'notes.jpg',
      mimeType: 'image/jpeg',
      size: String(MAX_DRIVE_UPLOAD_BYTES),
    }),
  ];
  const requests: RequestInit[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    requests.push(init);
    return responses.shift()!;
  });
  const location = await beginDriveUpload(
    'private-token',
    'folder',
    'notes.jpg',
    'image/jpeg',
    MAX_DRIVE_UPLOAD_BYTES,
  );
  assert.equal(new Headers(requests[0].headers).get('X-Upload-Content-Length'), '10000000000');
  const partial = await driveUploadProgress(
    'private-token',
    location,
    MAX_DRIVE_UPLOAD_BYTES,
    'image/jpeg',
    { start: 0, end: UPLOAD_CHUNK_BYTES - 1, body: new Uint8Array(UPLOAD_CHUNK_BYTES) },
  );
  assert.equal(partial.received, UPLOAD_CHUNK_BYTES);
  assert.equal(requests[1].redirect, 'manual');
  const completed = await driveUploadProgress(
    'private-token',
    location,
    MAX_DRIVE_UPLOAD_BYTES,
    'image/jpeg',
  );
  assert.equal(completed.file?.id, 'drive-file');
  assert.equal(completed.received, MAX_DRIVE_UPLOAD_BYTES);
  assert.equal(
    new Headers(requests[2].headers).get('Content-Range'),
    `bytes */${MAX_DRIVE_UPLOAD_BYTES}`,
  );
});

test('Drive rejects expired sessions, invalid ranges, wrong file sizes and unsafe URLs', async (t) => {
  const responses = [
    new Response(null, { status: 404 }),
    new Response(null, { status: 308, headers: { Range: 'bytes=0-999' } }),
    Response.json({ id: 'file', size: '99', mimeType: 'image/jpeg' }),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift()!);
  await assert.rejects(
    driveUploadProgress('token', 'https://www.googleapis.com/session', 100, 'image/jpeg'),
    /expired/,
  );
  await assert.rejects(
    driveUploadProgress('token', 'https://www.googleapis.com/session', 100, 'image/jpeg'),
    /invalid upload position/,
  );
  await assert.rejects(
    driveUploadProgress('token', 'https://www.googleapis.com/session', 100, 'image/jpeg'),
    /verify/,
  );
  await assert.rejects(
    driveUploadProgress('token', 'https://untrusted.example/session', 100, 'image/jpeg'),
    /Invalid/,
  );
});
