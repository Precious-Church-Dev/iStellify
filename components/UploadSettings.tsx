'use client';

import { useState } from 'react';
import { linkToDriveFolder, UPLOAD_CARDS } from '@/lib/upload-destinations';

export default function UploadSettings({
  saved,
  driveReady,
  act,
}: {
  saved: Record<string, string>;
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
        Route new attachments to a Google Workspace Shared drive folder for each card.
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
          const link = new FormData(event.currentTarget).get('link');
          setBusy(true);
          setError('');
          try {
            await act({ action: 'uploadDestination', card, link });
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
                {name === 'StelliLife' ? 'StelliLife habits' : name}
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
            key={card + (saved[card] || '')}
            defaultValue={saved[card] ? linkToDriveFolder(saved[card]) : ''}
            disabled={busy}
          />
        </label>
        <p className="fine-print wide">Save an empty link to use the existing default storage.</p>
        {error && (
          <p className="error wide" role="alert">
            {error}
          </p>
        )}
        <button className="button primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save destination'}
        </button>
      </form>
    </section>
  );
}
