export interface PixelImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const OPAQUE_ALPHA = 16;
const LIGHT_ALPHA = 128;
const MIN_COMPONENT = 24;

function inside(x: number, y: number, width: number, height: number): boolean {
  return x >= 0 && x < width && y >= 0 && y < height;
}

function largestOpaqueComponent(image: PixelImage): Uint8Array {
  const { width, height, data } = image;
  const labels = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  const isOpaque = (index: number) => data[index * 4 + 3] > OPAQUE_ALPHA;
  let bestStart = -1;
  let bestSize = 0;
  for (let start = 0; start < labels.length; start += 1) {
    if (labels[start] || !isOpaque(start)) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    labels[start] = 1;
    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = (index - x) / width;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (!inside(nx, ny, width, height)) continue;
          const next = ny * width + nx;
          if (labels[next] || !isOpaque(next)) continue;
          labels[next] = 1;
          queue[tail++] = next;
        }
      }
    }
    if (tail > bestSize) {
      bestSize = tail;
      bestStart = start;
    }
  }
  const main = new Uint8Array(width * height);
  if (bestStart < 0) return main;
  let head = 0;
  let tail = 0;
  queue[tail++] = bestStart;
  main[bestStart] = 1;
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    const y = (index - x) / width;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (!inside(nx, ny, width, height)) continue;
        const next = ny * width + nx;
        if (main[next] || !isOpaque(next)) continue;
        main[next] = 1;
        queue[tail++] = next;
      }
    }
  }
  return main;
}

function isLightSuitPixel(data: Uint8ClampedArray, index: number): boolean {
  const offset = index * 4;
  if (data[offset + 3] < LIGHT_ALPHA) return false;
  const r = data[offset];
  const g = data[offset + 1];
  const b = data[offset + 2];
  const min = Math.min(r, g, b);
  const max = Math.max(r, g, b);
  return min >= 190 && max - min <= 35 && g >= r - 10;
}

export function suitMask(image: PixelImage): Uint8Array {
  const { width, height } = image;
  const main = largestOpaqueComponent(image);
  const mask = new Uint8Array(width * height);
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  for (let start = 0; start < seen.length; start += 1) {
    if (seen[start] || !isLightSuitPixel(image.data, start)) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    let insideMain = 0;
    while (head < tail) {
      const index = queue[head++];
      if (main[index]) insideMain += 1;
      const x = index % width;
      const y = (index - x) / width;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (!inside(nx, ny, width, height)) continue;
          const next = ny * width + nx;
          if (seen[next] || !isLightSuitPixel(image.data, next)) continue;
          seen[next] = 1;
          queue[tail++] = next;
        }
      }
    }
    if (tail < MIN_COMPONENT || insideMain * 2 <= tail) continue;
    for (let i = 0; i < tail; i += 1) mask[queue[i]] = 1;
  }
  return mask;
}

function hslToRgb(color: string): [number, number, number] {
  const [h, s, l] = (color.match(/[\d.]+/g) ?? []).map(Number);
  const saturation = (s ?? 0) / 100;
  const lightness = (l ?? 0) / 100;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const hue = (((h ?? 0) % 360) + 360) % 360;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lightness - chroma / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [chroma, x, 0];
  else if (hue < 120) [r, g, b] = [x, chroma, 0];
  else if (hue < 180) [r, g, b] = [0, chroma, x];
  else if (hue < 240) [r, g, b] = [0, x, chroma];
  else if (hue < 300) [r, g, b] = [x, 0, chroma];
  else [r, g, b] = [chroma, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

export function recolorSuit(image: PixelImage, color: string, mask = suitMask(image)): void {
  const [cr, cg, cb] = hslToRgb(color);
  const { data } = image;
  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index]) continue;
    const offset = index * 4;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    data[offset] = Math.round(cr * luminance);
    data[offset + 1] = Math.round(cg * luminance);
    data[offset + 2] = Math.round(cb * luminance);
  }
}
