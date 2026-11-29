import { UploadError } from './upload-policy.ts';

export type DriveProgress = {
  received: number;
  file?: { id: string; name: string; webViewLink?: string };
};

export async function beginDriveUpload(
  bearer: string,
  folder: string,
  name: string,
  mime: string,
  size: number,
) {
  const result = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,webViewLink,size,mimeType',
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + bearer,
        'Content-Type': 'application/json',
        'X-Upload-Content-Type': mime,
        'X-Upload-Content-Length': String(size),
      },
      body: JSON.stringify({ name, parents: [folder] }),
      signal: AbortSignal.timeout(30_000),
    },
  );
  const location = result.headers.get('location');
  if (!result.ok || !location || new URL(location).origin !== 'https://www.googleapis.com')
    throw new UploadError(503, 'Unable to start the Drive upload.');
  return location;
}

export async function driveUploadProgress(
  bearer: string,
  location: string,
  total: number,
  mime: string,
  chunk?: { start: number; end: number; body: Uint8Array },
): Promise<DriveProgress> {
  if (new URL(location).origin !== 'https://www.googleapis.com')
    throw new UploadError(503, 'Invalid Drive upload session.');
  const result = await fetch(location, {
    method: 'PUT',
    redirect: 'manual', // Drive's 308 means resume incomplete, not a redirect.
    headers: {
      Authorization: 'Bearer ' + bearer,
      'Content-Type': mime,
      'Content-Length': String(chunk?.body.byteLength || 0),
      'Content-Range': chunk ? `bytes ${chunk.start}-${chunk.end}/${total}` : `bytes */${total}`,
    },
    body: chunk ? new Uint8Array(chunk.body) : new Uint8Array(),
    signal: AbortSignal.timeout(60_000),
  });
  if (result.status === 308) {
    const range = result.headers.get('range');
    const match = /^bytes=0-(\d+)$/.exec(range || '');
    const received = match ? Number(match[1]) + 1 : 0;
    if ((range && !match) || !Number.isSafeInteger(received) || received < 0 || received >= total)
      throw new UploadError(502, 'Drive returned an invalid upload position.');
    return { received };
  }
  if (result.status === 404 || result.status === 410)
    throw new UploadError(410, 'This upload has expired. Select the file again to restart.');
  if (!result.ok) throw new UploadError(503, 'Drive upload interrupted. Please retry.');
  const file = await result.json();
  if (!file.id || Number(file.size) !== total || file.mimeType !== mime)
    throw new UploadError(502, 'Drive could not verify the uploaded file.');
  return { received: total, file };
}
