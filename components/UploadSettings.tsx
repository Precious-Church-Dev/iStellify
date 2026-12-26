'use client';

import { useState } from 'react';
import { CHURCH_EXPENSE_UPLOAD, linkToDriveFolder, UPLOAD_CARDS } from '@/lib/upload-destinations';
import { ATTACHMENT_MAX_BYTES, uploadLimit, UPLOAD_SIZE_OPTIONS } from '@/lib/upload-policy';

export default function UploadSettings({
  saved,
  driveReady,
  act,
}: {
  saved: Record<string, { folderId?: string; maxFileBytes?: number }>;
  driveReady: boolean;
  act: (data: any) => Promise<any>;
}) {
  const [card, setCard] = useState('iNote');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <section className="panel">
      <h2>Upload destinations</h2>
      <p className="muted">
        Choose a Google Workspace Shared drive folder and maximum file size for each card.
      </p>
      <p className="fine-print">
        Limits apply to new uploads for the selected card. StelliLife habits share one setting.
        Daily limit: 20 uploads per member across cards.
      </p>
      <p className="fine-print">
        Profile photos, church event images, and Coach cover images use separate database storage
        and are not controlled here.
      </p>
      {!driveReady && (
        <p className="fine-print">
          Add the church Google Drive service account in Render before uploading to a configured
          folder.
        </p>
      )}
      <form
        className="inline-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const link = values.get('link');
          const maxFileBytes = card === CHURCH_EXPENSE_UPLOAD
            ? ATTACHMENT_MAX_BYTES : Number(values.get('maxFileBytes'));
          setBusy(true);
          setError('');
          try {
            await act({ action: 'uploadDestination', card, link, maxFileBytes });
          } catch (error) {
            setError((error as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Card
          <select
            value={card}
            onChange={(event) => {
              setCard(event.target.value);
              setError('');
            }}
            disabled={busy}
          >
            {UPLOAD_CARDS.map((name) => (
              <option key={name} value={name}>
                {name === 'iShare' ? 'iShare · Written reflections' : name === 'StelliLife' ? 'StelliLife habits' : name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Google Drive folder link
          <input
            name="link"
            type="url"
            placeholder="https://drive.google.com/drive/folders/…"
            key={card + (saved[card]?.folderId || '')}
            defaultValue={saved[card]?.folderId ? linkToDriveFolder(saved[card].folderId!) : ''}
            disabled={busy}
          />
        </label>
        <label>
          Maximum file size
          <select
            name="maxFileBytes"
            key={card + ':' + saved[card]?.maxFileBytes}
            defaultValue={card === CHURCH_EXPENSE_UPLOAD ? ATTACHMENT_MAX_BYTES : uploadLimit(card, saved[card]?.maxFileBytes)}
            disabled={busy || card === CHURCH_EXPENSE_UPLOAD}
          >
            {UPLOAD_SIZE_OPTIONS.map((option) => (
              <option key={option.bytes} value={option.bytes}>
                {option.label} per file
              </option>
            ))}
          </select>
        </label>
        <p className="fine-print wide">
          {card === CHURCH_EXPENSE_UPLOAD
            ? 'Receipts require a Shared drive folder and support files up to 10 MB.'
            : 'Larger files require a configured Drive destination. With an empty link, existing default storage applies with a 2 MB database limit.'}
        </p>
        {error && (
          <p className="error wide" role="alert">
            {error}
          </p>
        )}
        <button className="button primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save upload settings'}
        </button>
      </form>
    </section>
  );
}
