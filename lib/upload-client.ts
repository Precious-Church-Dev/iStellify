import { UploadError, UPLOAD_CHUNK_BYTES, validateUploadSize } from './upload-policy.ts';

export type AttachmentUpload = { file: File; subject: string; habit: string; uploadId?: string };

async function jsonRequest(url: string, options: RequestInit) {
  const response = await fetch(url, {
    ...options,
    signal: options.signal || AbortSignal.timeout(90_000),
  });
  const result = await response.json();
  if (!response.ok) throw new UploadError(response.status, result.error || 'Upload failed.');
  return result;
}

export async function uploadAttachment(
  upload: AttachmentUpload,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
) {
  validateUploadSize(upload.file.size);
  const activity = () => window.dispatchEvent(new Event('istelli-upload-activity'));
  const heartbeat = async () => {
    const response = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'heartbeat' }),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) activity();
  };
  const timer = window.setInterval(() => {
    void heartbeat().catch(() => {});
  }, 30_000);
  activity();
  try {
    const status = () =>
      jsonRequest('/api/attachments/uploads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({ action: 'status', uploadId: upload.uploadId }),
      });
    let progress;
    if (!upload.uploadId) {
      const header = new Uint8Array(await upload.file.slice(0, 32).arrayBuffer());
      progress = await jsonRequest('/api/attachments/uploads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          action: 'start',
          habit: upload.habit,
          subject: upload.subject,
          name: upload.file.name,
          size: upload.file.size,
          header: btoa(String.fromCharCode(...header)),
        }),
      });
      upload.uploadId = progress.uploadId;
    } else {
      progress = await status();
    }
    let failures = 0;
    while (!progress.id) {
      signal.throwIfAborted();
      const start = Number(progress.received);
      if (!Number.isSafeInteger(start) || start < 0 || start >= upload.file.size)
        throw Error('Upload progress could not be verified.');
      onProgress(Math.floor((start / upload.file.size) * 100));
      const end = Math.min(start + UPLOAD_CHUNK_BYTES, upload.file.size);
      try {
        const next = await jsonRequest(
          '/api/attachments/uploads?id=' + encodeURIComponent(upload.uploadId!),
          {
            method: 'PUT',
            signal,
            headers: {
              'Content-Type': 'application/octet-stream',
              'Content-Range': `bytes ${start}-${end - 1}/${upload.file.size}`,
            },
            body: upload.file.slice(start, end),
          },
        );
        if (next.received <= start && !next.id)
          throw new UploadError(503, 'Upload made no progress.');
        progress = next;
        failures = 0;
        activity();
      } catch (error) {
        if (signal.aborted) throw error;
        if (error instanceof UploadError && error.status < 500 && error.status !== 409) throw error;
        if (++failures > 3) throw Error('Upload interrupted. Use Resume upload to try again.');
        await new Promise((resolve) => setTimeout(resolve, 1000 * failures));
        try {
          progress = await status();
        } catch (statusError) {
          if (
            statusError instanceof UploadError &&
            statusError.status < 500 &&
            statusError.status !== 409
          )
            throw statusError;
        }
      }
    }
    onProgress(100);
    return progress as { id: string; name: string };
  } finally {
    window.clearInterval(timer);
  }
}

// The database/short Drive path uses a single multipart request.
export function uploadInlineAttachment(
  upload: AttachmentUpload, signal: AbortSignal, onProgress: (percent: number) => void,
) {
  const body = new FormData();
  body.set('file', upload.file);
  body.set('subject', upload.subject);
  body.set('habit', upload.habit);
  return new Promise<{ id: string }>((resolve, reject) => {
    signal.throwIfAborted();
    const request = new XMLHttpRequest();
    request.open('POST', '/api/attachments');
    request.responseType = 'json';
    request.timeout = 90_000;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.floor((100 * event.loaded) / event.total));
    };
    const cancel = () => request.abort();
    signal.addEventListener('abort', cancel, { once: true });
    request.onloadend = () => signal.removeEventListener('abort', cancel);
    request.onload = () => {
      if (request.status >= 200 && request.status < 300 && request.response?.id) resolve(request.response);
      else reject(Error(request.response?.error || 'Upload failed.'));
    };
    request.onerror = request.onabort = request.ontimeout = () => reject(Error('Upload interrupted.'));
    request.send(body);
  });
}
