'use client';
import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { ATTACHMENT_MAX_BYTES, uploadSizeLabel, validateUploadSize } from '@/lib/upload-policy';
import { uploadAttachment, type AttachmentUpload } from '@/lib/upload-client';

export default function CardAttachment({
  habit,
  subject,
  attachment,
  disabled,
  onChange,
  onUploading,
  label,
  required,
  imageOnly,
}: {
  habit: string;
  subject: string;
  attachment?: string;
  disabled: boolean;
  onChange: (id: string) => void;
  onUploading?: (value: boolean) => void;
  label?: string;
  required?: boolean;
  imageOnly?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [policy, setPolicy] = useState<{ maxFileBytes: number; drive: boolean } | null>(null);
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
  async function send(file: File) {
    setError('');
    setBusy(true);
    setProgress(0);
    onUploading?.(true);
    const abort = new AbortController();
    controller.current = abort;
    try {
      if (
        pending.current &&
        (pending.current.file !== file ||
          pending.current.subject !== subject ||
          pending.current.habit !== habit)
      )
        await discard();
      let result;
      if (policy && file.size > policy.maxFileBytes)
        throw Error(`Maximum file size is ${uploadSizeLabel(policy.maxFileBytes)} for this card.`);
      if (file.size > ATTACHMENT_MAX_BYTES) {
        validateUploadSize(file.size);
        if (pending.current?.file !== file || pending.current.subject !== subject)
          pending.current = { file, subject, habit };
        result = await uploadAttachment(pending.current, abort.signal, setProgress);
      } else {
        pending.current = null;
        const body = new FormData();
        body.set('file', file);
        body.set('subject', subject);
        body.set('habit', habit);
        const response = await fetch('/api/attachments', {
          method: 'POST',
          body,
          signal: abort.signal,
        });
        result = await response.json();
        if (!response.ok) throw Error(result.error || 'Upload failed.');
      }
      onChange(result.id);
      pending.current = null;
    } catch (error) {
      setError(
        abort.signal.aborted
          ? 'Upload paused. Use Resume upload to continue.'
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
          ? `Uploading… ${progress}%`
          : attachment
            ? 'Replace attachment'
            : label || 'Attach an image or PDF'}
        <input
          type="file"
          accept={
            imageOnly
              ? 'image/png,image/jpeg,image/webp,image/heic'
              : 'image/png,image/jpeg,image/webp,image/heic,application/pdf'
          }
          disabled={disabled || busy}
          onChange={async (event) => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            if (!file) return;
            try {
              await send(file);
            } finally {
              input.value = '';
            }
          }}
        />
      </label>
      {policy && (
        <small className="muted">
          Up to {uploadSizeLabel(policy.maxFileBytes)} per file
          {policy.drive ? ' with church Google Drive' : ''}. Keep this page open while uploading.
        </small>
      )}
      {busy && pending.current && (
        <div>
          <progress value={progress} max={100} aria-label="Upload progress" />
          <button type="button" className="text-button" onClick={() => controller.current?.abort()}>
            Pause upload
          </button>
        </div>
      )}
      {!busy && pending.current && error && pending.current.subject === subject && (
        <div className="inline-actions">
          <button
            type="button"
            className="text-button"
            disabled={disabled}
            onClick={() => send(pending.current!.file)}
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
      {attachment && (
        <div className="inline-actions">
          <a href={'/api/attachments?id=' + encodeURIComponent(attachment)}>Download attachment</a>
          <button
            type="button"
            className="text-button"
            disabled={disabled || busy}
            onClick={() => onChange('')}
          >
            Remove attachment
          </button>
        </div>
      )}
      {required && !attachment && <small className="muted">Required for submission.</small>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
