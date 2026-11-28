'use client';
import { useState } from 'react';
import { Upload } from 'lucide-react';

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
  return (
    <div>
      <label className="upload-field">
        <Upload size={17} />
        {busy
          ? 'Uploading…'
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
            setError('');
            setBusy(true);
            onUploading?.(true);
            try {
              const body = new FormData();
              body.set('file', file);
              body.set('subject', subject);
              body.set('habit', habit);
              const response = await fetch('/api/attachments', { method: 'POST', body });
              const result = await response.json();
              if (!response.ok) throw Error(result.error || 'Upload failed.');
              onChange(result.id);
            } catch (error) {
              setError((error as Error).message);
            } finally {
              input.value = '';
              setBusy(false);
              onUploading?.(false);
            }
          }}
        />
      </label>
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
