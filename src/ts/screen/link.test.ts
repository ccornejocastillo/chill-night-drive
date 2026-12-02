import { describe, expect, it } from 'vitest';
import { parseYouTubeLink } from './link';

const VIDEO = 'dQw4w9WgXcQ';
const LIST = 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG';

describe('parseYouTubeLink', () => {
  it('reads a video link in every common form', () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${VIDEO}`,
      `https://youtu.be/${VIDEO}?si=abc`,
      `https://m.youtube.com/watch?v=${VIDEO}`,
      `https://music.youtube.com/watch?v=${VIDEO}`,
      `https://www.youtube.com/shorts/${VIDEO}`,
      `https://www.youtube.com/embed/${VIDEO}`,
      `https://www.youtube.com/live/${VIDEO}`,
    ]) {
      expect(parseYouTubeLink(url)).toEqual({ videoId: VIDEO });
    }
  });

  it('reads a playlist, and a video inside a playlist', () => {
    expect(parseYouTubeLink(`https://www.youtube.com/playlist?list=${LIST}`)).toEqual({ listId: LIST });
    expect(parseYouTubeLink(`https://www.youtube.com/watch?v=${VIDEO}&list=${LIST}&index=3`)).toEqual({
      videoId: VIDEO,
      listId: LIST,
    });
  });

  it('accepts links without a scheme, with a capitalized scheme and with spaces around', () => {
    expect(parseYouTubeLink(`youtu.be/${VIDEO}`)).toEqual({ videoId: VIDEO });
    expect(parseYouTubeLink(`Https://youtu.be/${VIDEO}`)).toEqual({ videoId: VIDEO });
    expect(parseYouTubeLink(`HTTPS://www.youtube.com/watch?v=${VIDEO}`)).toEqual({ videoId: VIDEO });
    expect(parseYouTubeLink(`  https://youtu.be/${VIDEO}  `)).toEqual({ videoId: VIDEO });
  });

  it('plays a "Mix" (RD… list) as the video alone, since mixes cannot be embedded', () => {
    expect(parseYouTubeLink(`https://www.youtube.com/watch?v=${VIDEO}&list=RD${VIDEO}`)).toEqual({ videoId: VIDEO });
  });

  it('rejects other sites, look-alike hosts and malformed ids', () => {
    for (const url of [
      'https://vimeo.com/123456',
      `https://youtube.com.evil.example/watch?v=${VIDEO}`,
      `https://notyoutube.com/watch?v=${VIDEO}`,
      'https://www.youtube.com/watch?v=short',
      'https://www.youtube.com/',
      'hello',
      '',
    ]) {
      expect(parseYouTubeLink(url)).toBeNull();
    }
  });
});
