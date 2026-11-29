// Decimal GB, matching the size displayed to members.
export const MAX_DRIVE_UPLOAD_BYTES = 10_000_000_000;
export const ATTACHMENT_MAX_BYTES = 10_485_760;
export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
export const UPLOAD_SIZE_OPTIONS = [
  { bytes: ATTACHMENT_MAX_BYTES, label: '10 MB' },
  { bytes: 50_000_000, label: '50 MB' },
  { bytes: 100_000_000, label: '100 MB' },
  { bytes: 500_000_000, label: '500 MB' },
  { bytes: 1_000_000_000, label: '1 GB' },
  { bytes: 5_000_000_000, label: '5 GB' },
  { bytes: MAX_DRIVE_UPLOAD_BYTES, label: '10 GB' },
];

export function uploadLimit(card: string, configured?: unknown) {
  return UPLOAD_SIZE_OPTIONS.some((option) => option.bytes === configured)
    ? (configured as number)
    : card === 'iNote'
      ? MAX_DRIVE_UPLOAD_BYTES
      : ATTACHMENT_MAX_BYTES;
}

export function uploadSizeLabel(bytes: number) {
  return (
    UPLOAD_SIZE_OPTIONS.find((option) => option.bytes === bytes)?.label || `${bytes / 1_000_000} MB`
  );
}

export class UploadError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function validateUploadSize(size: unknown): asserts size is number {
  if (
    typeof size !== 'number' ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > MAX_DRIVE_UPLOAD_BYTES
  )
    throw new UploadError(413, 'Choose an image or PDF up to 10 GB.');
}

export function attachmentMime(bytes: Uint8Array): string {
  const text = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes[0] === 0x89 && text(1, 4) === 'PNG') return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (text(0, 5) === '%PDF-') return 'application/pdf';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  if (text(4, 8) === 'ftyp' && /heic|heix|hevc|hevx|mif1/.test(text(8, 32))) return 'image/heic';
  throw new UploadError(400, 'Only PNG, JPEG, WEBP, HEIC and PDF files are accepted.');
}

export function chunkRange(value: string | null, total: number) {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(value || '');
  if (!match) throw new UploadError(400, 'Invalid upload range.');
  const [start, end, declared] = match.slice(1).map(Number);
  if (
    ![start, end, declared].every(Number.isSafeInteger) ||
    declared !== total ||
    start < 0 ||
    end < start ||
    end >= total ||
    end - start + 1 > UPLOAD_CHUNK_BYTES ||
    (end + 1 !== total && (end - start + 1) % (256 * 1024) !== 0)
  )
    throw new UploadError(400, 'Invalid upload range.');
  return { start, end, length: end - start + 1 };
}

// Never call formData()/arrayBuffer() on a multi-GB request.
export async function boundedBody(req: Request, max: number): Promise<Uint8Array> {
  if (Number(req.headers.get('content-length') || 0) > max)
    throw new UploadError(413, 'Upload request is too large.');
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.length;
      if (size > max) {
        await reader.cancel();
        throw new UploadError(413, 'Upload request is too large.');
      }
      chunks.push(item.value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
}
