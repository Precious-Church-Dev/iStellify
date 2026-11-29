// Local integration fixture. Never load this module on a deployed server.
import { generateKeyPairSync } from 'node:crypto';
if (
  process.env.RENDER ||
  process.env.DATABASE_URL ||
  process.env.MOCK_UPLOAD_DRIVE !== 'true' ||
  !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.APP_URL || '')
)
  throw Error('Mock Drive is restricted to isolated local upload checks.');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
  client_email: 'synthetic@example.test',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
const originalFetch = globalThis.fetch;
const sessions = new Map();
globalThis.fetch = async (input, options = {}) => {
  const url = String(input);
  if (url === 'https://oauth2.googleapis.com/token')
    return Response.json({ access_token: 'synthetic-only', expires_in: 3600 });
  if (!url.startsWith('https://www.googleapis.com/')) return originalFetch(input, options);
  if (url.includes('uploadType=resumable')) {
    const headers = new Headers(options.headers);
    const id = 'mock-' + sessions.size;
    const metadata = JSON.parse(options.body);
    sessions.set(id, {
      id,
      name: metadata.name,
      mimeType: headers.get('X-Upload-Content-Type'),
      size: headers.get('X-Upload-Content-Length'),
      received: 0,
      dropped: new Set(),
    });
    return new Response(null, {
      headers: { Location: 'https://www.googleapis.com/mock-session/' + id },
    });
  }
  if (url.includes('/mock-session/')) {
    const file = sessions.get(url.split('/').at(-1));
    if (!file) return new Response(null, { status: 404 });
    const range = new Headers(options.headers).get('Content-Range');
    if (!range.startsWith('bytes */')) {
      const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
      if (!match || Number(match[1]) !== file.received || Number(match[3]) !== Number(file.size))
        return new Response(null, { status: 400 });
      file.received = Number(match[2]) + 1;
      // Simulate losing the response after Drive persisted each chunk, including the final one.
      if (!file.dropped.has(file.received)) {
        file.dropped.add(file.received);
        throw new TypeError('Synthetic lost acknowledgement');
      }
    }
    if (file.received === Number(file.size)) return Response.json(file);
    return new Response(null, {
      status: 308,
      headers: file.received ? { Range: 'bytes=0-' + (file.received - 1) } : {},
    });
  }
  if (url.includes('alt=media')) {
    const id = new URL(url).pathname.split('/').at(-1);
    const file = sessions.get(id);
    if (!file) return new Response(null, { status: 404 });
    const range = new Headers(options.headers).get('Range');
    const length = range ? 100 : Number(file.size);
    let remaining = length;
    return new Response(
      new ReadableStream({
        pull(controller) {
          if (!remaining) {
            controller.close();
            return;
          }
          const chunk = new Uint8Array(Math.min(65536, remaining));
          remaining -= chunk.length;
          controller.enqueue(chunk);
        },
      }),
      {
        status: range ? 206 : 200,
        headers: {
          'Content-Length': String(length),
          'Accept-Ranges': 'bytes',
          ...(range ? { 'Content-Range': `bytes 0-99/${file.size}` } : {}),
        },
      },
    );
  }
  return Response.json({
    mimeType: 'application/vnd.google-apps.folder',
    driveId: 'synthetic-drive',
    trashed: false,
    capabilities: { canAddChildren: true },
  });
};
