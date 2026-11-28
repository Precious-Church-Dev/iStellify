import { DAILY, MONTHLY, WEEKLY } from './domain.ts';

export const UPLOAD_CARDS = [...DAILY, ...WEEKLY, ...MONTHLY, 'StelliLife'];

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
  if (habit === 'iTithes' && (data.method === 'E-Wallet' || data.method === 'Bank Transfer'))
    return 'Upload a transaction screenshot before submitting.';
}
