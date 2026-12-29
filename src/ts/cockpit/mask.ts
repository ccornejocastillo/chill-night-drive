import { COCKPIT } from '../config';

// How the street lamps' light falls on a drawing (docs/design.md §5.5): a mask made from the drawing itself.

export const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = fail;
    img.src = src;
  });

/** An image's luminance, lifted ×`COCKPIT.cabinLight.lift`, as the alpha of a white image (an object URL). */
export async function liftedMask(draw: (g: CanvasRenderingContext2D) => void, w: number, h: number): Promise<string> {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return '';
  draw(g);
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const lift = COCKPIT.cabinLight.lift;
  for (let i = 0; i < d.length; i += 4) {
    // luminance (sRGB weights), premultiplied by the drawing's own alpha, lifted and clamped
    const lum = ((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) * d[i + 3]) / 255;
    d[i] = d[i + 1] = d[i + 2] = 255;
    d[i + 3] = Math.min(255, lum * lift);
  }
  g.putImageData(img, 0, 0);
  const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b ?? new Blob()), 'image/png'));
  return URL.createObjectURL(blob);
}

export const setMask = (el: HTMLElement, url: string) => {
  if (url) el.style.maskImage = el.style.webkitMaskImage = `url(${url})`;
};
