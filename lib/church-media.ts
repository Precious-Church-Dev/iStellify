export type ChurchMediaKind = 'view' | 'slides';
export const CHURCH_MEDIA_FRAGMENTS = 1;

export function churchMediaEmbed(value: unknown, kind: ChurchMediaKind): string | null {
  if (typeof value !== 'string') return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const path = url.pathname.split('/').filter(Boolean);
  if (kind === 'view') {
    const youTubeId =
      url.hostname === 'youtu.be' && path.length === 1 ? path[0]
        : ['www.youtube.com', 'youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname)
          ? url.pathname === '/watch' ? url.searchParams.get('v')
            : ['embed', 'shorts', 'live'].includes(path[0]) ? path[1] : null
          : null;
    if (youTubeId && /^[\w-]{11}$/.test(youTubeId))
      return 'https://www.youtube-nocookie.com/embed/' + youTubeId;
  }
  if (url.hostname === 'drive.google.com') {
    const id = path[0] === 'file' && path[1] === 'd' ? path[2]
      : ['open', 'uc'].includes(path[0]) ? url.searchParams.get('id') : null;
    if (id && /^[\w-]{8,}$/.test(id)) {
      const key = url.searchParams.get('resourcekey');
      const search = key && /^[\w-]+$/.test(key) ? '?resourcekey=' + encodeURIComponent(key) : '';
      return 'https://drive.google.com/file/d/' + id + '/preview' + search;
    }
  }
  if (kind === 'slides' && url.hostname === 'docs.google.com') {
    const deck = /^\/presentation\/d\/(p\/)?([\w-]{8,})(?:\/|$)/.exec(url.pathname);
    if (deck) return 'https://docs.google.com/presentation/d/' + (deck[1] || '') + deck[2] + '/embed';
  }
  return null;
}
