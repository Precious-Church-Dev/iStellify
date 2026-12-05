'use client';

import { useEffect, useState } from 'react';

function Attachment({ id, index, remove, disabled }: {
  id: string; index: number; remove?: (id: string) => void; disabled?: boolean;
}) {
  const url = '/api/attachments?id=' + encodeURIComponent(id);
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
  return <li>
    {preview && file.mime.startsWith('image/') &&
      <img src={url + '&preview=true'} alt="" width={84} height={64} loading="lazy"
        style={{ objectFit: 'contain' }} />}
    <div className="inline-actions">
      <a href={url + (preview ? '&preview=true' : '')} target="_blank" rel="noreferrer">{label}</a>
      {preview && <a href={url} aria-label={'Download ' + label}>Download</a>}
      {remove && <button type="button" className="text-button" disabled={disabled}
        onClick={() => remove(id)} aria-label={'Remove ' + label}>Remove</button>}
    </div>
  </li>;
}

export default function AttachmentList({ ids, remove, disabled }: {
  ids: string[]; remove?: (id: string) => void; disabled?: boolean;
}) {
  return ids.length > 0 && <ul aria-label="Attachments">
    {ids.map((id, index) => <Attachment key={id} id={id} index={index} remove={remove} disabled={disabled} />)}
  </ul>;
}
