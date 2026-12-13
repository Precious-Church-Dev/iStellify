'use client';

import { useEffect, useId, useRef, useState } from 'react';

function Attachment({ id, index, remove, disabled, previewByDefault }: {
  id: string; index: number; remove?: (id: string) => void; disabled?: boolean; previewByDefault: boolean;
}) {
  const url = '/api/attachments?id=' + encodeURIComponent(id);
  const [open, setOpen] = useState(previewByDefault);
  const [file, setFile] = useState<{ name: string; mime: string }>();
  const viewer = useRef<HTMLDialogElement>(null);
  const viewerTitle = useId();
  const [viewerOpen, setViewerOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(url + '&metadata=true', { signal: controller.signal })
      .then(async (response) => { if (response.ok) setFile(await response.json()); })
      .catch(() => {});
    return () => controller.abort();
  }, [url]);
  const label = file?.name || 'Attachment ' + (index + 1);
  const image = file && /^image\/(jpeg|png|webp)$/.test(file.mime);
  const pdf = file?.mime === 'application/pdf';
  const preview = image || pdf;
  const previewUrl = url + '&preview=true';
  const download = <a href={url} download aria-label={'Download ' + label}>{preview ? 'Download' : label + ' · Download'}</a>;
  function openViewer() {
    setZoomed(false);
    setViewerOpen(true);
    viewer.current?.showModal();
  }
  return <li className="attachment-list-item">
    <div className="inline-actions">
      {preview && <button type="button" className="text-button" aria-expanded={open}
        onClick={() => setOpen(!open)}>{open ? 'Hide preview' : 'Preview'} · {label}</button>}
      {image ? <button type="button" className="text-button" aria-haspopup="dialog"
        onClick={openViewer}>View full size</button> : download}
      {remove && <button type="button" className="text-button" disabled={disabled}
        onClick={() => remove(id)} aria-label={'Remove ' + label}>Remove</button>}
    </div>
    {open && pdf && <iframe className="attachment-preview-pdf" src={previewUrl} title={label} />}
    {open && image && <button type="button" className="attachment-preview-trigger" aria-haspopup="dialog"
      aria-label={'Enlarge ' + label} onClick={openViewer}>
      <img className="attachment-preview-image" src={previewUrl} alt={label} />
    </button>}
    {image && <dialog ref={viewer} className="attachment-image-viewer" aria-labelledby={viewerTitle}
      onClose={() => setViewerOpen(false)}>
      <div className="attachment-viewer-layout">
        <header className="attachment-viewer-header">
          <h2 id={viewerTitle}>{label}</h2>
          <div className="inline-actions">
            <button type="button" className="text-button" onClick={() => setZoomed(!zoomed)}>
              {zoomed ? 'Fit to screen' : 'Zoom in'}
            </button>
            {download}
            <button type="button" className="text-button" autoFocus onClick={() => viewer.current?.close()}>Close</button>
          </div>
        </header>
        <div className="attachment-viewer-scroll" tabIndex={0} role="region" aria-label="Screenshot preview">
          {viewerOpen && <img className={zoomed ? 'attachment-viewer-zoomed' : ''} src={previewUrl} alt={label} />}
        </div>
      </div>
    </dialog>}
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
