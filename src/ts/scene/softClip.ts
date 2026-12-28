/** Up to this brightness `softClip` changes nothing. */
const SOFT_KNEE = 0.8;

/**
 * GLSL `softClip(c)`: what is brighter than the screen can show rounds off to full brightness and
 * keeps its hue and saturation, instead of being cut color by color, which turned bright lights white.
 */
export const SOFT_CLIP = /* glsl */ `
vec3 softClip(vec3 c) {
  const float knee = ${SOFT_KNEE.toFixed(2)};
  float m = max(c.r, max(c.g, c.b));
  if (m <= knee) return c;
  return c * (1.0 - (1.0 - knee) * exp((knee - m) / (1.0 - knee))) / m;
}`;
