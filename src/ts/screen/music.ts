import { parseYouTubeLink, type YouTubeLink } from './link';
import { loadYouTubeApi, type YTPlayer, YTState } from './youtube';

const ICON_PLAY = 'M2.5 1v10L11 6z';
const ICON_PAUSE = 'M2 1h3v10H2zM7 1h3v10H7z';

/**
 * The Music tab of the car screen (docs/design.md §5.6): a YouTube player for a pasted playlist,
 * video, or video inside a playlist, with previous / play / next and a now-playing line.
 * Playback starts when the user submits the link (or presses play, if the browser blocked that).
 * A single video loops, so the music never stops.
 */
export class Music {
  private player: YTPlayer | null = null;
  private link: YouTubeLink | null = null;
  private playing = false;
  private readonly host: HTMLElement;
  private readonly message: HTMLElement;
  private readonly messageText: HTMLElement;
  private readonly addButton: HTMLButtonElement;
  private readonly now: HTMLElement;
  private readonly playButton: HTMLButtonElement;
  private readonly playIcon: SVGPathElement;
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;

  constructor(
    pane: HTMLElement,
    /** Shows where to paste a link (the top panel). */
    private readonly askForLink: () => void,
  ) {
    const q = <T extends Element>(sel: string) => {
      const found = pane.querySelector<T>(sel);
      if (!found) throw new Error(`music: ${sel} not found`);
      return found;
    };
    this.host = q('.player');
    this.message = q('.message');
    this.messageText = q('.message p');
    this.addButton = q<HTMLButtonElement>('.message .add');
    this.now = q('.now');
    this.playButton = q<HTMLButtonElement>('.play');
    this.playIcon = q<SVGPathElement>('.play path');
    this.prev = q<HTMLButtonElement>('.prev');
    this.next = q<HTMLButtonElement>('.next');
    this.addButton.addEventListener('click', () => this.askForLink());
    this.playButton.addEventListener('click', () => this.toggle());
    this.prev.addEventListener('click', () => this.previous());
    this.next.addEventListener('click', () => this.player?.nextVideo());
    this.refresh();
  }

  /** Loads a pasted link. Returns an error message for the user, or null if the player is loading. */
  async load(text: string): Promise<string | null> {
    const link = parseYouTubeLink(text);
    if (!link) return 'That is not a YouTube video or playlist link.';
    this.link = link;
    this.player?.destroy();
    this.player = null;
    this.playing = false;
    this.showMessage('Loading YouTube…');
    let YT;
    try {
      YT = await loadYouTubeApi();
    } catch {
      const error = 'YouTube could not be reached. Check your connection or blockers.';
      this.showMessage(error, true);
      return error;
    }
    if (this.link !== link) return null; // a newer link arrived meanwhile
    const target = document.createElement('div');
    this.host.replaceChildren(target);
    const vars: Record<string, string | number> = { controls: 0, playsinline: 1, rel: 0, modestbranding: 1 };
    if (link.listId) Object.assign(vars, { listType: 'playlist', list: link.listId });
    this.player = new YT.Player(target, {
      width: '100%',
      height: '100%',
      videoId: link.videoId,
      playerVars: vars,
      events: {
        onReady: () => {
          this.message.hidden = true;
          // pressing Play on the link counts as the user starting playback; if the browser still
          // blocks it (iOS Safari can, since the player loads after the tap), play waits for a tap
          this.player?.playVideo();
          this.refresh();
        },
        onStateChange: (e) => {
          // a video on its own loops; a playlist moves on by itself
          if (e.data === YTState.ENDED && !this.link?.listId) {
            this.player?.seekTo(0, true);
            this.player?.playVideo();
          }
          this.playing = e.data === YTState.PLAYING || e.data === YTState.BUFFERING;
          this.refresh();
        },
        onError: () => this.showMessage('This video cannot be played here. Try another link.', true),
      },
    });
    return null;
  }

  private toggle() {
    if (!this.player) {
      this.askForLink();
      return;
    }
    if (this.playing) this.player.pauseVideo();
    else this.player.playVideo();
  }

  /** In a playlist, the previous song; on a single video, back to the start. */
  private previous() {
    if (!this.player) return;
    if (this.link?.listId) this.player.previousVideo();
    else this.player.seekTo(0, true);
  }

  private showMessage(text: string, withButton = false) {
    this.message.hidden = false;
    this.messageText.textContent = text;
    this.addButton.hidden = !withButton;
    this.refresh();
  }

  private refresh() {
    const ready = this.player !== null;
    this.playIcon.setAttribute('d', this.playing ? ICON_PAUSE : ICON_PLAY);
    this.playButton.setAttribute('aria-label', this.playing ? 'Pause' : 'Play');
    this.prev.disabled = !ready;
    this.next.disabled = !ready || !this.link?.listId;
    const title = ready && this.playing ? this.player?.getVideoData().title : '';
    if (title) this.now.textContent = `♪ ${title}`;
    else if (!ready) this.now.textContent = '';
  }
}
