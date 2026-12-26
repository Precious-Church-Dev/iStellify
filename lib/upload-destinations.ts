import { DAILY, MONTHLY, WEEKLY } from './domain.ts';
import { RESTRICTED_ATTACHMENT_CARDS } from './prd223.ts';

export const CHURCH_EXPENSE_UPLOAD = 'StelliChurchExpense';
export const STELLI_SEEN_UPLOAD = 'StelliSeenEvidence';
export const UPLOAD_CARDS = [...DAILY, ...WEEKLY, ...MONTHLY, 'StelliLife', CHURCH_EXPENSE_UPLOAD, STELLI_SEEN_UPLOAD].filter(acceptsAttachment);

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
  if (habit === 'iTithes' && ['E-Wallet', 'Bank Transfer'].includes(String(data.method)))
    return 'Upload a transaction screenshot before submitting.';
  if (habit === 'iNote' && data.noteMode === 'written')
    return 'Upload your written iNote before submitting.';
  if (habit === 'iSpeak' && data.answerMode === 'written')
    return 'Upload your written answer before submitting.';
}

export function acceptsAttachment(habit: string) {
  return !RESTRICTED_ATTACHMENT_CARDS.includes(habit);
}

export function includesScreenshotImage(types: string[]) {
  return types.some(type => ['image/jpeg', 'image/png', 'image/webp', 'image/heic'].includes(type));
}
