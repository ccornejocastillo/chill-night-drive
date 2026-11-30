/** What a pasted YouTube link points to: a video, a playlist, or a video inside a playlist. */
export interface YouTubeLink {
  videoId?: string;
  listId?: string;
}

const VIDEO_ID = /^[\w-]{11}$/;
const LIST_ID = /^[\w-]{10,}$/;
const HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'];

/**
 * Reads a YouTube link: `watch?v=`, `youtu.be/`, `shorts/`, `embed/`, `playlist?list=` and links
 * that carry both a video and a playlist. Returns null when it is not a YouTube link we can play.
 */
export function parseYouTubeLink(text: string): YouTubeLink | null {
  let url: URL;
  try {
    url = new URL(text.trim().replace(/^(?!https?:\/\/)/i, 'https://'));
  } catch {
    return null;
  }
  if (!HOSTS.includes(url.hostname)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  let videoId: string | undefined;
  if (url.hostname === 'youtu.be') videoId = parts[0];
  else if (parts[0] === 'watch') videoId = url.searchParams.get('v') ?? undefined;
  else if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') videoId = parts[1];
  const list = url.searchParams.get('list') ?? undefined;
  const link: YouTubeLink = {};
  if (videoId && VIDEO_ID.test(videoId)) link.videoId = videoId;
  // "RD…" mixes are generated per user and cannot be embedded as a list; play the video alone
  if (list && LIST_ID.test(list) && !list.startsWith('RD')) link.listId = list;
  return link.videoId || link.listId ? link : null;
}
