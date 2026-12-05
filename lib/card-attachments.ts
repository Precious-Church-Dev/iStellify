export const MAX_CARD_ATTACHMENTS = 10;

export function cardAttachmentIds(data?: { attachmentIds?: unknown; attachmentId?: unknown }) {
  if (Array.isArray(data?.attachmentIds))
    return data.attachmentIds.filter((id): id is string => typeof id === 'string' && Boolean(id));
  return typeof data?.attachmentId === 'string' && data.attachmentId ? [data.attachmentId] : [];
}
