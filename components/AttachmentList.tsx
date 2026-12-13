'use client';

import { useEffect, useState } from 'react';

function Attachment({ id, index, remove, disabled, previewByDefault }: {
  id: string; index: number; remove?: (id: string) => void; disabled?: boolean; previewByDefault: boolean;
}) {
  const url = '/api/attachments?id=' + encodeURIComponent(id);
  const [open, setOpen] = useState(previewByDefault);
  const [file, setFile] = useState<{ name: string; mime: string }>();
  useEffect(() => {
    const controller = new AbortController();
    fetch(url + '&metadata=true', { signal: controller.signal })
      .then(async (response) => { if (response.ok) setFile(await response.json()); })
      .catch(() => {});
    return () => controller.abort();
  }, [url]);
  const label = file?.name || 'Attachment ' + (index + 1);
  const preview = file && (/^image\/(jpeg|png|webp)$/.test(file.mime) || file.mime === 'application/pdf');
  return <li className="attachment-list-item">
    <div className="inline-actions">
      {preview && <button type="button" className="text-button" aria-expanded={open}
        onClick={() => setOpen(!open)}>{open ? 'Hide preview' : 'Preview'} · {label}</button>}
      <a href={url} download aria-label={'Download ' + label}>{preview ? 'Download' : label + ' · Download'}</a>
      {remove && <button type="button" className="text-button" disabled={disabled}
        onClick={() => remove(id)} aria-label={'Remove ' + label}>Remove</button>}
    </div>
    {preview && open && (file.mime === 'application/pdf'
      ? <iframe className="attachment-preview-pdf" src={url + '&preview=true'} title={label} />
      : <img className="attachment-preview-image" src={url + '&preview=true'} alt={label} />)}
  </li>;
}

export default function AttachmentList({ ids, remove, disabled, previewByDefault = false }: {
  ids: string[]; remove?: (id: string) => void; disabled?: boolean; previewByDefault?: boolean;
}) {
  return ids.length > 0 && <ul aria-label="Attachments">
    {ids.map((id, index) => <Attachment key={id} id={id} index={index} remove={remove} disabled={disabled}
      previewByDefault={previewByDefault} />)}
  </ul>;
}
