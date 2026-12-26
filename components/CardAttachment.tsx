'use client';
import { MAX_CARD_ATTACHMENTS } from '@/lib/card-attachments';
import AttachmentList from './AttachmentList';
import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { ATTACHMENT_MAX_BYTES, uploadSizeLabel, validateUploadSize } from '@/lib/upload-policy';
import { uploadAttachment, uploadInlineAttachment, type AttachmentUpload } from '@/lib/upload-client';

export default function CardAttachment({
  habit,
  subject,
  attachments,
  disabled,
  onChange,
  onUploading,
  label,
  required,
}: {
  habit: string;
  subject: string;
  attachments: string[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
  onUploading?: (value: boolean) => void;
  label?: string;
  required?: boolean;
}) {
  const imagesOnly = habit === 'iShare' || (habit === 'iTithes' && required);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [policy, setPolicy] = useState<{ maxFileBytes: number; drive: boolean } | null>(null);
  const [uploadName, setUploadName] = useState('');
  const pending = useRef<AttachmentUpload | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    const abort = new AbortController();
    setPolicy(null);
    const params = new URLSearchParams({ habit, subject });
    fetch('/api/attachments/uploads?' + params, { signal: abort.signal })
      .then(async (response) => {
        if (response.ok) setPolicy(await response.json());
      })
      .catch(() => {});
    return () => abort.abort();
  }, [habit, subject]);
  async function discard() {
    if (pending.current?.uploadId) {
      const response = await fetch(
        '/api/attachments/uploads?id=' + encodeURIComponent(pending.current.uploadId),
        { method: 'DELETE' },
      );
      if (!response.ok) {
        const result = await response.json();
        throw Error(result.error || 'Unable to discard upload.');
      }
    }
    pending.current = null;
  }
  async function send(files: File[]) {
    if (attachments.length + files.length > MAX_CARD_ATTACHMENTS) {
      setError(`Attach up to ${MAX_CARD_ATTACHMENTS} files per card.`);
      return;
    }
    const saved = [...attachments];
    setError('');
    setBusy(true);
    setProgress(0);
    onUploading?.(true);
    const abort = new AbortController();
    controller.current = abort;
    try {
      for (const file of files) {
        setUploadName(file.name);
        setProgress(0);
        if (pending.current && (pending.current.file !== file ||
          pending.current.subject !== subject || pending.current.habit !== habit)) {
          await discard();
        }
        if (policy && file.size > policy.maxFileBytes)
          throw Error(`Maximum file size is ${uploadSizeLabel(policy.maxFileBytes)} for this card.`);
        const upload = pending.current ?? { file, subject, habit };
        const resumable = file.size > ATTACHMENT_MAX_BYTES;
        if (resumable) {
          validateUploadSize(file.size);
          pending.current = upload;
        }
        const result = resumable
          ? await uploadAttachment(upload, abort.signal, setProgress)
          : await uploadInlineAttachment(upload, abort.signal, setProgress);
        saved.push(result.id);
        onChange([...saved]);
        pending.current = null;
      }
    } catch (error) {
      setError(
        abort.signal.aborted
          ? pending.current ? 'Upload paused. Use Resume upload to continue.' : 'Upload interrupted.'
          : (error as Error).message,
      );
    } finally {
      setBusy(false);
      onUploading?.(false);
      controller.current = null;
    }
  }
  return (
    <div>
      <label className="upload-field">
        <Upload size={17} />
        {busy
          ? `Uploading ${uploadName}… ${progress}%`
          : label || 'Add images or PDFs'}
        <input
          type="file"
          multiple
          accept={imagesOnly ? 'image/png,image/jpeg,image/webp,image/heic,.heic' : 'image/png,image/jpeg,image/webp,image/heic,application/pdf,.heic'}
          disabled={disabled || busy || attachments.length >= MAX_CARD_ATTACHMENTS}
          onChange={async (event) => {
            const input = event.currentTarget;
            const files = Array.from(input.files || []);
            if (!files.length) return;
            if (imagesOnly && files.some(file => !/^image\/(png|jpeg|webp|heic)$/.test(file.type) && !/\.heic$/i.test(file.name))) {
              setError('Choose a JPEG, PNG, WebP or HEIC picture.');
              input.value = '';
              return;
            }
            try {
              await send(files);
            } finally {
              input.value = '';
            }
          }}
        />
      </label>
      {policy && (
        <small className="muted">
          Up to {MAX_CARD_ATTACHMENTS} files, {uploadSizeLabel(policy.maxFileBytes)} per file
          {policy.drive ? ' with church Google Drive' : ''}. Keep this page open while uploading.
        </small>
      )}
      {busy && (
        <div>
          <progress value={progress} max={100} aria-label={'Upload progress for ' + uploadName} />
          {pending.current && <button type="button" className="text-button" onClick={() => controller.current?.abort()}>
            Pause upload
          </button>}
        </div>
      )}
      {!busy && pending.current && error && pending.current.subject === subject && (
        <div className="inline-actions">
          <button
            type="button"
            className="text-button"
            disabled={disabled}
            onClick={() => send([pending.current!.file])}
          >
            Resume upload
          </button>
          <button
            type="button"
            className="text-button"
            disabled={disabled}
            onClick={async () => {
              try {
                await discard();
                setError('');
              } catch (error) {
                setError((error as Error).message);
              }
            }}
          >
            Discard upload
          </button>
        </div>
      )}
      <AttachmentList ids={attachments} disabled={disabled || busy}
        remove={(id) => onChange(attachments.filter((item) => item !== id))} />
      {required && !attachments.length && <small className="muted">Required for submission.</small>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
