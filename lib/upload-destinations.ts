import { DAILY, MONTHLY, WEEKLY } from './domain.ts';
import { RESTRICTED_ATTACHMENT_CARDS } from './prd223.ts';

export const UPLOAD_CARDS = [...DAILY, ...WEEKLY, ...MONTHLY, 'StelliLife'].filter(acceptsAttachment);

export function uploadDestinationKey(card: string) {
  return 'uploads.destination:' + card;
}

export function parseDriveFolder(link: string) {
  try {
    const url = new URL(link.trim());
    if (url.origin !== 'https://drive.google.com' || url.username || url.password) return undefined;
    return /^\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]+)\/?$/.exec(url.pathname)?.[1];
  } catch {
    return undefined;
  }
}

export function linkToDriveFolder(id: string) {
  return 'https://drive.google.com/drive/folders/' + id;
}

export function attachmentRequirement(habit: string, data: Record<string, unknown>) {
  if (habit === 'iNote' && data.noteMode === 'written')
    return 'Upload your written iNote before submitting.';
  if (habit === 'iSpeak' && data.answerMode === 'written')
    return 'Upload your written answer before submitting.';
}

export function acceptsAttachment(habit: string) {
  return !RESTRICTED_ATTACHMENT_CARDS.includes(habit);
}

export function imageEvidence(habit: string) {
  return ['iNote', 'iSpeak', 'iTithes'].includes(habit);
}
