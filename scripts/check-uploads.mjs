// Run against the isolated synthetic server preloaded with mock-upload-drive.mjs.
import assert from 'node:assert/strict';
const base = process.env.TEST_URL || 'http://127.0.0.1:3100';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  throw Error('Upload checks are restricted to localhost.');
const password = process.env.DEMO_PASSWORD;
if (!password) throw Error('Set the synthetic DEMO_PASSWORD.');
async function call(path, data, cookie = '', origin = base) {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return {
    status: response.status,
    body: await response.json(),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}
async function login(pcm) {
  const result = await call('/api/auth', { action: 'login', pcm, password });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.cookie;
}
const alex = await login('PCM0003');
const other = await login('PCM0008');
const admin = await login('PCM0001');
const setting = {
  action: 'uploadDestination',
  card: 'iNote',
  link: 'https://drive.google.com/drive/folders/synthetic-folder',
  maxFileBytes: 10_000_000_000,
};
assert.equal((await call('/api/app', setting, alex)).status, 403);
assert.equal(
  (await call('/api/app', { ...setting, maxFileBytes: 10_000_000_001 }, admin)).status,
  400,
);
const memberState = await (await fetch(base + '/api/app', { headers: { Cookie: alex } })).json();
assert.equal(memberState.admin, null);
assert.equal(memberState.uploadDestinations, undefined);
const start = {
  action: 'start',
  habit: 'iNote',
  name: 'synthetic.jpg',
  size: 13_000_000,
  header: Buffer.from([0xff, 0xd8, 0xff]).toString('base64'),
};
assert.equal((await call('/api/attachments/uploads', start)).status, 401);
assert.equal(
  (await call('/api/attachments/uploads', start, alex, 'https://unrelated.example')).status,
  403,
);
assert.equal(
  (await call('/api/attachments/uploads', { ...start, subject: 'demo-PCM0008' }, alex)).status,
  403,
);
assert.equal(
  (await call('/api/attachments/uploads', { ...start, size: 10_000_000_001 }, alex)).status,
  413,
);
assert.equal(
  (await call('/api/attachments/uploads', { ...start, header: 'd3Jvbmc=' }, alex)).status,
  400,
);
assert.equal((await call('/api/attachments/uploads', start, alex)).status, 503);
assert.equal(
  (
    await call(
      '/api/app',
      {
        action: 'uploadDestination',
        card: 'iNote',
        link: 'https://drive.google.com/drive/folders/synthetic-folder',
      },
      admin,
    )
  ).status,
  200,
);
let result = await call('/api/attachments/uploads', start, alex);
assert.equal(result.status, 200, JSON.stringify(result.body));
const id = result.body.uploadId;
assert.ok(id);
assert.ok(!JSON.stringify(result.body).includes('googleapis.com'));
assert.equal(
  (await call('/api/attachments/uploads', { action: 'status', uploadId: id }, other)).status,
  404,
);
const chunkSize = result.body.chunkSize;
async function put(startOffset, length, cookie = alex, invalidSignature = false, uploadId = id) {
  const body = new Uint8Array(length);
  if (!invalidSignature) body.set([0xff, 0xd8, 0xff]);
  const response = await fetch(base + '/api/attachments/uploads?id=' + uploadId, {
    method: 'PUT',
    headers: {
      Origin: base,
      Cookie: cookie,
      'Content-Range': `bytes ${startOffset}-${startOffset + length - 1}/${start.size}`,
    },
    body,
  });
  return { status: response.status, body: await response.json() };
}
assert.equal((await put(chunkSize, start.size - chunkSize)).status, 409);
assert.equal((await put(0, chunkSize, alex, true)).status, 400);
assert.equal((await put(0, chunkSize, other)).status, 404);
assert.equal((await put(0, chunkSize)).status, 503); // Drive accepted it; acknowledgement was lost.
result = await call('/api/attachments/uploads', { action: 'status', uploadId: id }, alex);
assert.equal(result.body.received, chunkSize);
assert.equal((await put(chunkSize, start.size - chunkSize)).status, 503);
result = await call('/api/attachments/uploads', { action: 'status', uploadId: id }, alex);
assert.equal(result.body.id, id);
assert.equal(result.body.received, start.size);
assert.equal(
  (await call('/api/attachments/uploads', { action: 'status', uploadId: id }, alex)).body.id,
  id,
);
assert.equal(
  (await fetch(base + '/api/attachments?id=' + id, { headers: { Cookie: other } })).status,
  403,
);
const download = await fetch(base + '/api/attachments?id=' + id, {
  headers: { Cookie: alex, Range: 'bytes=0-99' },
});
assert.equal(download.status, 206);
assert.equal((await download.arrayBuffer()).byteLength, 100);
assert.equal(download.headers.get('content-range'), `bytes 0-99/${start.size}`);
const boundary = await call('/api/attachments/uploads', { ...start, size: 10_000_000_000 }, alex);
assert.equal(boundary.status, 200, JSON.stringify(boundary.body));
// A second Drive-backed card has its own independently editable limit.
assert.equal(
  (await call('/api/app', { ...setting, card: 'iSpeak', maxFileBytes: 1_000_000_000 }, admin))
    .status,
  200,
);
const limits = await (
  await fetch(base + '/api/attachments/uploads?habit=iSpeak', { headers: { Cookie: alex } })
).json();
assert.deepEqual(limits, { maxFileBytes: 1_000_000_000, drive: true });
const speech = await call('/api/attachments/uploads', { ...start, habit: 'iSpeak' }, alex);
assert.equal(speech.status, 200, JSON.stringify(speech.body));
assert.equal((await put(0, chunkSize, alex, false, speech.body.uploadId)).status, 503);
assert.equal(
  (
    await call(
      '/api/attachments/uploads',
      { action: 'status', uploadId: speech.body.uploadId },
      alex,
    )
  ).body.received,
  chunkSize,
);
assert.equal(
  (await put(chunkSize, start.size - chunkSize, alex, false, speech.body.uploadId)).status,
  503,
);
const speechDone = await call(
  '/api/attachments/uploads',
  { action: 'status', uploadId: speech.body.uploadId },
  alex,
);
assert.equal(speechDone.body.id, speech.body.uploadId);
assert.match(speechDone.body.name, /iSpeak/);
assert.equal(
  (await call('/api/app', { ...setting, card: 'iSpeak', maxFileBytes: 10_485_760 }, admin)).status,
  200,
);
assert.equal(
  (await call('/api/attachments/uploads', { ...start, habit: 'iSpeak' }, alex)).status,
  413,
);
const smallReceipt = new FormData();
smallReceipt.set('habit', 'iTithes');
smallReceipt.set('file', new Blob(['%PDF-1.7\nSynthetic receipt\n'], { type: 'application/pdf' }), 'receipt.pdf');
const smallReceiptResponse = await fetch(base + '/api/attachments', {
  method: 'POST',
  headers: { Origin: base, Cookie: admin },
  body: smallReceipt,
});
assert.equal(smallReceiptResponse.status, 200, await smallReceiptResponse.clone().text());
assert.ok((await smallReceiptResponse.json()).id);
assert.equal((await call('/api/app', { ...setting, card: 'iTithes' }, admin)).status, 200);
const receipt = await call('/api/attachments/uploads',
  { ...start, habit: 'iTithes', name: 'synthetic.pdf', header: Buffer.from('%PDF-').toString('base64') },
  alex,
);
assert.equal(receipt.status, 200, JSON.stringify(receipt.body));
assert.ok(receipt.body.uploadId);
const discardReceipt = await fetch(base + '/api/attachments/uploads?id=' + receipt.body.uploadId, {
  method: 'DELETE',
  headers: { Origin: base, Cookie: alex },
});
assert.equal(discardReceipt.status, 200);
console.log(
  'PASS admin-only configuration, private member allowances, independent card limits and PDF tithe evidence',
);
// Remaining reservations share the original daily quota with completed uploads.
for (let n = 0; n < 17; n++)
  assert.equal((await call('/api/attachments/uploads', start, alex)).status, 200);
assert.equal((await call('/api/attachments/uploads', start, alex)).status, 429);
const small = new FormData();
small.set('habit', 'iNote');
small.set('file', new Blob([new Uint8Array([0xff, 0xd8, 0xff])]), 'small.jpg');
assert.equal(
  (
    await fetch(base + '/api/attachments', {
      method: 'POST',
      headers: { Origin: base, Cookie: alex },
      body: small,
    })
  ).status,
  429,
);
console.log(
  'PASS upload authorization, origin checks, signatures, 10 GB boundary, chunk recovery, idempotent completion, private streamed range downloads, and shared daily quota',
);
const abandoned = await fetch(base + '/api/attachments/uploads?id=' + boundary.body.uploadId, {
  method: 'DELETE',
  headers: { Origin: base, Cookie: alex },
});
assert.equal(abandoned.status, 200);
assert.equal((await call('/api/attachments/uploads', start, alex)).status, 200);
const parallel = await Promise.all(
  Array.from({ length: 21 }, () => call('/api/attachments/uploads', start, other)),
);
assert.equal(parallel.filter((r) => r.status === 200).length, 20);
assert.equal(parallel.filter((r) => r.status === 429).length, 1);
console.log(
  'PASS discarded uploads release their reservation and concurrent starts respect the daily limit',
);
