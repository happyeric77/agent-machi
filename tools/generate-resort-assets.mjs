#!/usr/bin/env node
// Generates the pre-rendered pixel-art tile set for the 2D Canvas resort.
// Deterministic output so re-running the script reproduces the committed assets.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = "assets/resort";
mkdirSync(OUT, { recursive: true });

const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
function rgb(hex) {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function mix(a, b, t) {
  return [clamp(a[0] + (b[0] - a[0]) * t), clamp(a[1] + (b[1] - a[1]) * t), clamp(a[2] + (b[2] - a[2]) * t)];
}
function mul(a, f) {
  return [clamp(a[0] * f), clamp(a[1] * f), clamp(a[2] * f)];
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Img {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.d = new Uint8Array(w * h * 4);
  }
  get(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return [0, 0, 0, 0];
    const i = (y * this.w + x) * 4;
    return [this.d[i], this.d[i + 1], this.d[i + 2], this.d[i + 3]];
  }
  set(x, y, c, a = 255) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    if (a >= 255) {
      this.d[i] = clamp(c[0]);
      this.d[i + 1] = clamp(c[1]);
      this.d[i + 2] = clamp(c[2]);
      this.d[i + 3] = 255;
      return;
    }
    if (a <= 0) return;
    const da = this.d[i + 3] / 255;
    const sa = a / 255;
    const outA = sa + da * (1 - sa);
    if (outA <= 0) return;
    this.d[i] = clamp((c[0] * sa + this.d[i] * da * (1 - sa)) / outA);
    this.d[i + 1] = clamp((c[1] * sa + this.d[i + 1] * da * (1 - sa)) / outA);
    this.d[i + 2] = clamp((c[2] * sa + this.d[i + 2] * da * (1 - sa)) / outA);
    this.d[i + 3] = clamp(outA * 255);
  }
  rect(x, y, w, h, c, a = 255) {
    for (let yy = y; yy < y + h; yy += 1) for (let xx = x; xx < x + w; xx += 1) this.set(xx, yy, c, a);
  }
  hline(x0, x1, y, c, a = 255) {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x += 1) this.set(x, y, c, a);
  }
  vline(x, y0, y1, c, a = 255) {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y += 1) this.set(x, y, c, a);
  }
  ellipse(cx, cy, rx, ry, c, a = 255) {
    if (rx <= 0 || ry <= 0) return;
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y += 1) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x += 1) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, c, a);
      }
    }
  }
  ellipseOutline(cx, cy, rx, ry, c, a = 255) {
    for (let y = Math.floor(cy - ry) - 1; y <= Math.ceil(cy + ry) + 1; y += 1) {
      for (let x = Math.floor(cx - rx) - 1; x <= Math.ceil(cx + rx) + 1; x += 1) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const d = dx * dx + dy * dy;
        if (d <= 1 && d >= 0.72) this.set(x, y, c, a);
      }
    }
  }
  roundRect(x, y, w, h, r, c, a = 255) {
    for (let yy = 0; yy < h; yy += 1) {
      for (let xx = 0; xx < w; xx += 1) {
        const px = x + xx;
        const py = y + yy;
        const dx = Math.max(x + r - px, 0, px - (x + w - 1 - r));
        const dy = Math.max(y + r - py, 0, py - (y + h - 1 - r));
        if (dx * dx + dy * dy <= r * r) this.set(px, py, c, a);
      }
    }
  }
  roundRectOutline(x, y, w, h, r, c, a = 255, thickness = 1) {
    for (let yy = -thickness; yy < h + thickness; yy += 1) {
      for (let xx = -thickness; xx < w + thickness; xx += 1) {
        const px = x + xx;
        const py = y + yy;
        const dx = Math.max(x + r - px, 0, px - (x + w - 1 - r));
        const dy = Math.max(y + r - py, 0, py - (y + h - 1 - r));
        const inside = dx * dx + dy * dy <= r * r;
        if (!inside) continue;
        const dx2 = Math.max(x + r - (px + 1), 0, px + 1 - (x + w - 1 - r));
        const dy2 = Math.max(y + r - (py + 1), 0, py + 1 - (y + h - 1 - r));
        const dx3 = Math.max(x + r - (px - 1), 0, px - 1 - (x + w - 1 - r));
        const dy3 = Math.max(y + r - (py - 1), 0, py - 1 - (y + h - 1 - r));
        const onEdge =
          dx2 * dx2 + dy2 * dy2 > r * r ||
          dx3 * dx3 + dy * dy > r * r ||
          dx * dx + dy3 * dy3 > r * r;
        if (onEdge) this.set(px, py, c, a);
      }
    }
  }
  poly(points, c, a = 255) {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of points) {
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y += 1) {
      const xs = [];
      for (let i = 0; i < points.length; i += 1) {
        const [x1, y1] = points[i];
        const [x2, y2] = points[(i + 1) % points.length];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
          xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
        }
      }
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        for (let x = Math.ceil(xs[i]); x <= Math.floor(xs[i + 1]); x += 1) this.set(x, y, c, a);
      }
    }
  }
  line(x0, y0, x1, y1, c, a = 255) {
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    let dx = Math.abs(x1 - x0);
    let dy = Math.abs(y1 - y0);
    let sx = x0 < x1 ? 1 : -1;
    let sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let x = x0;
    let y = y0;
    for (;;) {
      this.set(x, y, c, a);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
    }
  }
  blit(src, dx, dy) {
    for (let y = 0; y < src.h; y += 1) {
      for (let x = 0; x < src.w; x += 1) {
        const i = (y * src.w + x) * 4;
        if (src.d[i + 3] === 0) continue;
        this.set(dx + x, dy + y, [src.d[i], src.d[i + 1], src.d[i + 2]], src.d[i + 3]);
      }
    }
  }
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function encodePng(img) {
  const stride = img.w * 4;
  const raw = Buffer.alloc((stride + 1) * img.h);
  for (let y = 0; y < img.h; y += 1) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(img.d.buffer, img.d.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.w, 0);
  ihdr.writeUInt32BE(img.h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
function save(name, img) {
  writeFileSync(join(OUT, name), encodePng(img));
  return img;
}

// Master palette kept warm and slightly desaturated like the golden sample.
const C = {
  ink: rgb("#3b2b23"),
  woodDark: rgb("#5b3a26"),
  wood: rgb("#8f5a35"),
  woodLight: rgb("#bd7d48"),
  woodHi: rgb("#e0a263"),
  cream: rgb("#f4e2b9"),
  creamHi: rgb("#fff3d6"),
  creamLo: rgb("#d4bb8b"),
  grassDark: rgb("#4d8a3a"),
  grass: rgb("#68a948"),
  grassLight: rgb("#82c05c"),
  grassHi: rgb("#9ed26d"),
  sand: rgb("#e8c882"),
  sandLight: rgb("#f5dda3"),
  sandDark: rgb("#cda965"),
  sea: rgb("#49b2b6"),
  seaDark: rgb("#2f8b99"),
  seaDeep: rgb("#247284"),
  seaLight: rgb("#73d0cd"),
  foam: rgb("#e9fbf5"),
  white: rgb("#f6f4ee"),
  whiteShade: rgb("#cfd5d6"),
  screen: rgb("#17222d"),
  eye: rgb("#62d8d0"),
  eyeHi: rgb("#a8f4ec"),
  antenna: rgb("#f2c543"),
  antennaDark: rgb("#b9861c"),
  blush: rgb("#f0a0a5"),
  pink: rgb("#e970a6"),
  pinkDark: rgb("#b94b7e"),
  red: rgb("#e04b43"),
  redDark: rgb("#9e2d2b"),
};

const ROOFS = {
  teal: { base: rgb("#3fa39d"), light: rgb("#7bd0c5"), dark: rgb("#246f6c"), accent: rgb("#59b9b0") },
  coral: { base: rgb("#dd7560"), light: rgb("#f4a58f"), dark: rgb("#a74a3c"), accent: rgb("#eb927b") },
  mustard: { base: rgb("#dca845"), light: rgb("#f2cf78"), dark: rgb("#a67628"), accent: rgb("#e9bb5e") },
  lavender: { base: rgb("#a77adc"), light: rgb("#cbb0f0"), dark: rgb("#7550ac"), accent: rgb("#bb94e6") },
  mint: { base: rgb("#88c4a0"), light: rgb("#b4e0c0"), dark: rgb("#579173"), accent: rgb("#9fd4b2") },
};

// ---------- seamless ground tiles ----------
function makeGrass() {
  const w = 108;
  const h = 84;
  const img = new Img(w, h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const t =
        Math.sin((2 * Math.PI * x * 2) / w + Math.cos((2 * Math.PI * y) / h)) * 0.5 +
        Math.cos((2 * Math.PI * y * 3) / h + Math.sin((2 * Math.PI * x * 2) / w)) * 0.5;
      img.set(x, y, t > 0.45 ? C.grassLight : t < -0.55 ? mix(C.grass, C.grassDark, 0.55) : C.grass);
    }
  }
  const rng = mulberry32(0x6a55);
  const wp = (x, y, c, a) => img.set(((x % w) + w) % w, ((y % h) + h) % h, c, a);
  for (let i = 0; i < 190; i += 1) {
    const x = Math.floor(rng() * w);
    const y = Math.floor(rng() * h);
    const kind = rng();
    if (kind < 0.42) {
      wp(x, y, C.grassDark);
      wp(x, y - 1, C.grassLight);
      wp(x + 1, y, C.grassDark);
    } else if (kind < 0.72) {
      wp(x, y, C.grassHi);
      wp(x, y - 1, C.grassLight);
    } else {
      wp(x, y, C.grassDark);
      wp(x - 1, y - 1, C.grassLight);
    }
  }
  // tiny clover patches
  for (let i = 0; i < 14; i += 1) {
    const x = Math.floor(rng() * w);
    const y = Math.floor(rng() * h);
    wp(x, y, C.grassHi);
    wp(x + 1, y, C.grassLight);
    wp(x, y + 1, C.grassDark);
  }
  return save("grass.png", img);
}

function makeSand() {
  const w = 108;
  const h = 60;
  const img = new Img(w, h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const ripple = Math.sin((2 * Math.PI * y * 2) / h + Math.sin((2 * Math.PI * x) / w) * 0.8);
      img.set(x, y, ripple > 0.55 ? C.sandLight : ripple < -0.65 ? mix(C.sand, C.sandDark, 0.45) : C.sand);
    }
  }
  const rng = mulberry32(0x5a4d);
  for (let i = 0; i < 120; i += 1) {
    const x = Math.floor(rng() * w);
    const y = Math.floor(rng() * h);
    const c = rng() < 0.5 ? C.sandLight : C.sandDark;
    img.set(x, y, c);
    if (rng() < 0.25) img.set(x + 1, y, c);
  }
  for (let i = 0; i < 3; i += 1) {
    const x = Math.floor(rng() * w);
    const y = Math.floor(rng() * h);
    img.set(x, y, C.creamHi);
    img.set(x + 1, y, C.sandDark);
  }
  return save("sand.png", img);
}

function makeSea() {
  const w = 108;
  const h = 60;
  const img = new Img(w, h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const wave =
        Math.sin((2 * Math.PI * y * 2) / h + Math.sin((2 * Math.PI * x * 2) / w) * 0.9) * 0.6 +
        Math.sin((2 * Math.PI * (x + y * 2)) / w) * 0.4;
      img.set(x, y, wave > 0.42 ? C.seaLight : wave < -0.5 ? C.seaDark : C.sea);
    }
  }
  const rng = mulberry32(0x5ea);
  for (let i = 0; i < 60; i += 1) {
    const x = Math.floor(rng() * w);
    const y = Math.floor(rng() * h);
    img.set(x, y, rng() < 0.5 ? C.seaLight : C.seaDeep);
  }
  return save("sea.png", img);
}

function makeWaves() {
  const w = 108;
  const h = 24;
  const img = new Img(w, h);
  for (let k = 0; k < 2; k += 1) {
    for (let x = 0; x < w; x += 1) {
      const y =
        5 + k * 10 + Math.round(Math.sin((2 * Math.PI * (x * 2)) / w + k * 1.7) * 2.2);
      const y2 = y + Math.round(Math.sin((2 * Math.PI * (x * 2)) / w + 1.3 + k * 1.7) * 1.2);
      img.set(x, (y + h) % h, C.foam, 220);
      img.set(x, (y + 1 + h) % h, C.foam, 145);
      img.set(x, (y2 + 2 + h) % h, C.seaLight, 130);
    }
  }
  for (let i = 0; i < 18; i += 1) {
    const x = (i * 17 + 5) % w;
    const y = (i * 7 + 3) % h;
    img.set(x, y, C.foam, 235);
    img.set(x + 1, y, C.foam, 170);
  }
  return save("waves.png", img);
}

// ---------- shared decor helpers ----------
function leafClump(img, cx, cy, r, rng, palette = [C.grassDark, C.grass, C.grassLight, C.grassHi]) {
  img.ellipse(cx + 1, cy + 2, r, r * 0.82, mul(C.grassDark, 0.75));
  for (let i = 0; i < r * 1.6; i += 1) {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng()) * r * 0.78;
    const x = cx + Math.cos(a) * d;
    const y = cy + Math.sin(a) * d * 0.78;
    const pick = palette[Math.floor(rng() * palette.length)];
    img.ellipse(x, y, 2 + rng() * (r * 0.28), 1.6 + rng() * (r * 0.2), pick);
  }
  for (let i = 0; i < Math.max(2, r * 0.45); i += 1) {
    const x = cx + (rng() - 0.5) * r * 1.3;
    const y = cy - 2 + (rng() - 0.5) * r * 0.9;
    img.set(x - 1, y, C.grassHi);
    img.set(x, y - 1, C.grassHi);
    img.set(x + 1, y, C.grassLight);
    img.set(x, y + 1, C.grassLight);
  }
}
function flowerDots(img, cx, cy, rx, ry, count, colors, rng) {
  for (let i = 0; i < count; i += 1) {
    const x = Math.round(cx + (rng() - 0.5) * rx * 2);
    const y = Math.round(cy + (rng() - 0.5) * ry * 2);
    const c = colors[Math.floor(rng() * colors.length)];
    img.set(x, y, c);
    img.set(x + 1, y, c);
    img.set(x, y + 1, mul(c, 0.82));
    img.set(x + 1, y + 1, mul(c, 0.82));
    if (rng() < 0.5) img.set(x, y, C.creamHi);
  }
}
const FLOWERS = [rgb("#f27d96"), rgb("#f6b35b"), rgb("#ffe27a"), rgb("#f7eef0"), rgb("#c68ee8")];

// ---------- villa tiles ----------
function drawVillaTile(roofName) {
  const R = ROOFS[roofName];
  const grass = makeGrass();
  const img = new Img(216, 168);
  for (let ty = 0; ty < 2; ty += 1) for (let tx = 0; tx < 2; tx += 1) img.blit(grass, tx * 108, ty * 84);
  const cx = 108;
  const rng = mulberry32(0x1000 + roofName.length * 997);
  // soft ground shadow
  img.ellipse(cx, 145, 98, 11, mul(C.grassDark, 0.62), 110);
  // back side hedges
  leafClump(img, 19, 126, 13, rng);
  leafClump(img, 197, 126, 13, rng);

  // roof
  const topY = 22;
  const eaveY = 70;
  const topHalf = 62;
  const eaveHalf = 101;
  for (let y = topY; y <= eaveY; y += 1) {
    const t = (y - topY) / (eaveY - topY);
    const half = topHalf + (eaveHalf - topHalf) * t;
    for (let x = Math.ceil(cx - half); x <= Math.floor(cx + half); x += 1) {
      const row = y - topY;
      const band = Math.floor(row / 6);
      const ry = row % 6;
      const local = x - cx + 110 + (band % 2) * 5;
      const rx = ((local % 12) + 12) % 12;
      let col = R.base;
      if (ry === 0) col = R.light;
      else if (ry === 1) col = R.accent;
      else if (ry >= 4) col = R.dark;
      if (rx === 0) col = R.dark;
      else if (rx === 1 && ry < 4) col = R.accent;
      if (ry === 5) col = mul(R.dark, 0.86);
      // gentle left-to-right light falloff
      const side = (x - (cx - half)) / (half * 2);
      if (side > 0.72) col = mix(col, R.dark, 0.22);
      if (side < 0.14) col = mix(col, R.light, 0.2);
      img.set(x, y, col);
    }
  }
  // roof outline
  for (let y = topY - 1; y <= eaveY + 1; y += 1) {
    const t = (y - topY) / (eaveY - topY);
    const half = topHalf + (eaveHalf - topHalf) * Math.max(0, Math.min(1, t)) + 1;
    img.set(Math.round(cx - half), y, C.ink);
    img.set(Math.round(cx + half), y, C.ink);
  }
  img.hline(cx - topHalf - 1, cx + topHalf + 1, topY - 1, C.ink);
  // ridge cap
  img.rect(cx - topHalf - 3, topY - 1, topHalf * 2 + 7, 5, R.dark);
  img.hline(cx - topHalf - 2, cx + topHalf + 2, topY, R.light);
  img.hline(cx - topHalf - 2, cx + topHalf + 2, topY + 3, C.ink);
  // chimney / roof vent
  img.rect(cx + 42, 12, 15, 24, mul(C.creamLo, 0.86));
  img.rect(cx + 42, 12, 4, 24, C.cream);
  img.rect(cx + 53, 12, 4, 24, mul(C.creamLo, 0.72));
  img.rect(cx + 40, 10, 19, 4, C.woodDark);
  img.hline(cx + 40, cx + 58, 13, C.woodHi);
  for (let y = 16; y < 36; y += 4) img.hline(cx + 42, cx + 56, y, mul(C.creamLo, 0.75));
  img.vline(cx + 49, 14, 35, mul(C.creamLo, 0.8));
  img.rect(cx + 40, 9, 19, 2, C.ink);
  // eave trim with little rafter ends
  img.rect(cx - eaveHalf - 1, eaveY, eaveHalf * 2 + 3, 4, C.woodDark);
  img.hline(cx - eaveHalf, cx + eaveHalf, eaveY + 1, C.wood);
  for (let x = cx - eaveHalf + 3; x <= cx + eaveHalf - 3; x += 9) img.vline(x, eaveY + 2, eaveY + 4, C.woodHi);

  // building body
  img.rect(cx - 90, 73, 181, 66, C.ink);
  img.rect(cx - 88, 74, 177, 63, C.woodDark);
  const wall = mix(C.cream, R.light, 0.1);
  img.rect(cx - 84, 78, 169, 30, wall);
  // back wall planks
  for (let x = cx - 80; x < cx + 85; x += 13) img.vline(x, 79, 107, mul(wall, 0.9));
  // interior floor, tinted by roof colour
  const floorA = mix(C.cream, R.light, 0.38);
  const floorB = mix(floorA, R.base, 0.18);
  for (let y = 108; y < 132; y += 1) {
    for (let x = cx - 84; x <= cx + 84; x += 1) {
      const tx = Math.floor((x - (cx - 84)) / 16);
      const ty = Math.floor((y - 108) / 12);
      img.set(x, y, (tx + ty) % 2 === 0 ? floorA : floorB);
    }
  }
  for (let x = cx - 84; x <= cx + 84; x += 16) img.vline(x, 108, 131, mul(R.dark, 0.65));
  for (let y = 108; y <= 131; y += 12) img.hline(cx - 84, cx + 84, y, mul(R.dark, 0.65));
  // shadow cast by eaves
  img.rect(cx - 84, 78, 169, 4, mul(C.woodDark, 0.7), 115);
  // side wall beams and center divider post
  img.rect(cx - 88, 74, 7, 63, C.wood);
  img.rect(cx - 88, 74, 2, 63, C.woodLight);
  img.rect(cx + 81, 74, 7, 63, C.wood);
  img.rect(cx + 85, 74, 3, 63, C.woodDark);
  img.rect(cx - 4, 74, 8, 59, C.woodDark);
  img.rect(cx - 2, 75, 3, 57, C.woodLight);
  img.vline(cx + 3, 74, 132, C.wood);
  // base sill and doorstep
  img.rect(cx - 90, 133, 181, 6, C.woodDark);
  img.hline(cx - 88, cx + 88, 134, C.woodHi);
  img.rect(cx - 86, 139, 173, 5, C.creamLo);
  img.hline(cx - 86, cx + 86, 139, C.creamHi);
  for (let x = cx - 80; x < cx + 86; x += 24) img.vline(x, 139, 143, C.woodDark);
  img.hline(cx - 86, cx + 86, 144, C.woodDark);

  // ---- office (left) ----
  // wall shelf + potted plant + books + picture
  img.rect(cx - 79, 88, 34, 3, C.woodDark);
  img.hline(cx - 78, cx - 46, 88, C.woodHi);
  img.rect(cx - 75, 81, 6, 7, rgb("#b36b45"));
  img.rect(cx - 75, 81, 6, 2, rgb("#d58b5e"));
  img.ellipse(cx - 72, 78, 4, 3, C.grassLight);
  img.set(cx - 73, 76, C.grassHi);
  img.set(cx - 70, 76, C.grass);
  for (let i = 0; i < 3; i += 1) {
    img.rect(cx - 64 + i * 3, 83, 3, 5, [rgb("#d96a55"), rgb("#3fa39d"), rgb("#dca845")][i]);
  }
  // framed art
  img.rect(cx - 42, 81, 24, 18, C.woodDark);
  img.rect(cx - 40, 83, 20, 14, rgb("#bfe4e0"));
  img.rect(cx - 40, 93, 20, 4, rgb("#6fb8c0"));
  img.ellipse(cx - 32, 87, 3, 3, C.antenna);
  img.vline(cx - 36, 91, 96, C.grass);
  img.set(cx - 35, 90, C.grassLight);
  // desk lamp glow
  img.ellipse(cx - 73, 102, 13, 10, C.antenna, 46);
  // desk top and front
  img.rect(cx - 80, 116, 69, 4, C.woodHi);
  img.hline(cx - 80, cx - 12, 116, C.woodLight);
  img.hline(cx - 80, cx - 12, 119, C.woodDark);
  img.rect(cx - 78, 120, 65, 12, C.wood);
  img.rect(cx - 78, 120, 65, 2, C.woodLight);
  for (let x = cx - 58; x < cx - 14; x += 22) {
    img.rect(x, 123, 18, 7, C.woodDark);
    img.rect(x + 1, 124, 16, 5, mix(C.wood, C.woodLight, 0.35));
    img.set(x + 9, 126, C.woodHi);
  }
  img.rect(cx - 78, 130, 4, 5, C.woodDark);
  img.rect(cx - 17, 130, 4, 5, C.woodDark);
  // lamp
  img.rect(cx - 76, 113, 8, 3, C.woodDark);
  img.vline(cx - 73, 101, 113, C.woodDark);
  img.vline(cx - 72, 101, 113, C.woodHi);
  img.poly([
    [cx - 79, 100],
    [cx - 67, 100],
    [cx - 69, 92],
    [cx - 77, 92],
  ], C.antenna);
  img.hline(cx - 77, cx - 68, 93, rgb("#ffe37a"));
  img.hline(cx - 79, cx - 67, 100, C.antennaDark);
  img.set(cx - 73, 102, C.antennaDark);

  // ---- rest nook (right) ----
  // small round window on back wall
  img.ellipse(cx + 42, 91, 11, 10, C.woodDark);
  img.ellipse(cx + 42, 91, 8, 7, rgb("#9ed7d4"));
  img.rect(cx + 34, 95, 17, 4, rgb("#5eaeb7"));
  img.vline(cx + 42, 84, 98, C.woodLight);
  img.hline(cx + 34, cx + 50, 91, C.woodLight);
  // hammock posts
  for (const px of [cx + 17, cx + 69]) {
    img.rect(px, 88, 5, 44, C.ink);
    img.rect(px + 1, 89, 3, 42, C.wood);
    img.vline(px + 1, 89, 130, C.woodHi);
    img.rect(px - 1, 87, 7, 3, C.woodDark);
    img.hline(px - 1, px + 5, 87, C.woodLight);
  }
  // hammock fabric: quadratic sag
  const x0 = cx + 20;
  const x1 = cx + 70;
  const xm = (x0 + x1) / 2;
  const yEdge = 96;
  const ySag = 116;
  for (let x = x0; x <= x1; x += 1) {
    const t = (x - x0) / (x1 - x0);
    const u = 1 - t;
    const y = Math.round(u * u * yEdge + 2 * u * t * ySag + t * t * yEdge);
    const bulge = Math.round(Math.sin(t * Math.PI) * 4);
    for (let d = -1; d <= 1 + bulge; d += 1) {
      const col = d <= 0 ? C.creamHi : d === 1 ? C.cream : d === bulge ? mul(C.creamLo, 0.88) : C.creamLo;
      img.set(x, y + d, col);
    }
    if (Math.round(t * 9) % 2 === 0 && t > 0.2 && t < 0.8) {
      img.set(x, y - 1, R.accent);
      img.set(x, y, R.base);
    }
  }
  img.line(x0 - 2, 95, x0 + 1, 97, C.rope || rgb("#d8bc86"));
  img.line(x1 - 1, 97, x1 + 2, 95, rgb("#d8bc86"));
  img.hline(cx + 30, cx + 36, 104, C.creamLo);
  // little side stool with plant
  img.rect(cx + 76, 118, 7, 13, C.woodDark);
  img.rect(cx + 77, 119, 5, 11, C.wood);
  img.rect(cx + 75, 116, 9, 3, C.woodLight);
  img.ellipse(cx + 79, 113, 4, 3, C.grassLight);
  img.set(cx + 80, 111, C.grassHi);

  // front bushes with flowers
  leafClump(img, 35, 139, 13, rng);
  flowerDots(img, 35, 137, 11, 8, 5, FLOWERS, rng);
  leafClump(img, 181, 139, 13, rng);
  flowerDots(img, 181, 137, 11, 8, 5, FLOWERS, rng);
  // little flowers around the plot
  flowerDots(img, 16, 155, 7, 5, 3, FLOWERS, rng);
  flowerDots(img, 200, 155, 7, 5, 3, FLOWERS, rng);
  for (let i = 0; i < 12; i += 1) {
    const x = 8 + Math.floor(rng() * 200);
    const y = 150 + Math.floor(rng() * 12);
    img.set(x, y, C.grassHi);
    img.set(x, y - 1, C.grassLight);
    img.set(x + 1, y, C.grassDark);
  }
  return save(`villa-${roofName}.png`, img);
}

// ---------- reception desk ----------
function makeReception() {
  const img = new Img(128, 116);
  const rng = mulberry32(0xbeac);
  img.ellipse(64, 103, 50, 8, C.ink, 75);
  // thatched roof
  img.poly([
    [19, 28],
    [109, 28],
    [118, 62],
    [10, 62],
  ], C.ink);
  img.poly([
    [21, 30],
    [107, 30],
    [115, 60],
    [13, 60],
  ], rgb("#d9ae5c"));
  for (let y = 31; y < 60; y += 1) {
    const t = (y - 30) / 30;
    const half = 43 + 8 * t;
    for (let x = Math.ceil(64 - half); x <= Math.floor(64 + half); x += 1) {
      const strand = ((x + (y % 2) * 2) % 5 + 5) % 5;
      let col = rgb("#d9ae5c");
      if (strand === 0) col = rgb("#b3843e");
      else if (strand === 1) col = rgb("#f0d083");
      if (y > 52 && strand > 2) col = rgb("#c49445");
      img.set(x, y, col);
    }
  }
  img.hline(11, 19, 60, C.ink);
  for (let x = 14; x <= 112; x += 4) {
    img.set(x, 61 + (x % 3 === 0 ? 1 : 0), rgb("#b3843e"));
    img.set(x + 1, 62, rgb("#9b6f34"));
  }
  // ridge straw tufts
  for (let x = 24; x < 104; x += 6) {
    img.set(x, 29, rgb("#f0d083"));
    img.set(x + 2, 28, rgb("#b3843e"));
  }
  // red flower on top
  img.ellipse(64, 23, 9, 5, C.grassDark);
  for (const [fx, fy] of [[58, 24], [68, 23], [64, 20]]) {
    img.ellipse(fx, fy, 4, 3, C.grassLight);
    img.ellipse(fx, fy - 2, 2.4, 2, C.red);
    img.set(fx, fy - 3, rgb("#ff8a7a"));
  }
  img.ellipse(70, 18, 2.2, 2.2, C.red);
  img.set(69, 17, rgb("#ffb0a2"));
  // posts
  for (const px of [23, 98]) {
    img.rect(px, 58, 7, 42, C.ink);
    img.rect(px + 1, 59, 5, 40, C.wood);
    img.vline(px + 2, 60, 98, C.woodHi);
  }
  // counter
  img.rect(20, 72, 88, 7, C.ink);
  img.rect(21, 72, 86, 5, C.woodHi);
  img.hline(21, 106, 72, C.creamHi);
  img.rect(20, 77, 88, 24, C.ink);
  img.rect(22, 78, 84, 21, C.wood);
  img.rect(22, 78, 84, 3, C.woodLight);
  for (let x = 26; x < 104; x += 15) {
    img.rect(x, 84, 12, 12, C.woodDark);
    img.rect(x + 1, 85, 10, 10, mix(C.wood, C.woodLight, 0.25));
    img.set(x + 6, 90, C.woodHi);
  }
  img.rect(22, 98, 84, 3, C.woodDark);
  // little bell / bowl on counter
  img.rect(44, 68, 8, 3, C.antennaDark);
  img.ellipse(48, 67, 3.5, 2.5, C.antenna);
  img.set(47, 66, rgb("#ffe37a"));
  img.rect(78, 69, 10, 3, C.creamLo);
  img.rect(80, 68, 6, 1, C.creamHi);
  // small flower pots on counter ends
  img.rect(25, 69, 5, 4, rgb("#b36b45"));
  img.ellipse(27, 67, 3.5, 3, C.grassLight);
  img.set(28, 65, C.grassHi);
  return save("reception.png", img);
}

// ---------- plaza ----------
function makePlaza() {
  const img = new Img(384, 152);
  const rng = mulberry32(0x91a2);
  // drop shadow
  img.roundRect(10, 14, 364, 132, 30, C.ink, 55);
  img.roundRect(6, 6, 372, 136, 30, C.ink);
  img.roundRect(8, 8, 368, 132, 28, C.woodDark);
  // paving base
  img.roundRect(9, 9, 366, 130, 27, C.sandDark);
  img.roundRect(10, 10, 364, 128, 26, rgb("#d8b47c"));
  // cobbles: staggered blocks
  for (let row = 0; row < 8; row += 1) {
    const y = 12 + row * 16;
    for (let col = -1; col < 16; col += 1) {
      const x = 10 + col * 25 + (row % 2) * 12;
      if (x < 10 || x > 360) continue;
      const jitter = rng();
      const base = jitter < 0.22 ? rgb("#e3c38e") : jitter > 0.78 ? rgb("#cfa76e") : rgb("#d8b47c");
      img.rect(x + 1, y + 1, 22, 12, base);
      img.hline(x + 1, Math.min(356, x + 22), y + 1, rgb("#ecd3a1"));
      img.hline(x + 1, Math.min(356, x + 22), y + 12, rgb("#b9915d"));
      if (rng() < 0.3) img.set(x + 5 + Math.floor(rng() * 10), y + 5 + Math.floor(rng() * 4), rgb("#c39b62"));
    }
  }
  // clip corners visually: cover outside with transparent by redrawing rounded mask? Rebuild with mask.
  const mask = new Img(384, 152);
  mask.roundRect(8, 8, 368, 132, 28, C.ink);
  for (let y = 0; y < 152; y += 1) {
    for (let x = 0; x < 384; x += 1) {
      if (mask.get(x, y)[3] === 0) img.set(x, y, [0, 0, 0], 0);
    }
  }
  // corner flower planters
  const corners = [
    [44, 34],
    [340, 34],
    [44, 120],
    [340, 120],
  ];
  for (const [px, py] of corners) {
    img.ellipse(px, py + 3, 22, 12, mul(C.grassDark, 0.72), 140);
    leafClump(img, px, py, 16, rng);
    flowerDots(img, px, py - 2, 15, 9, 12, FLOWERS, rng);
  }
  // low hedges left and right of center
  for (const side of [-1, 1]) {
    const hx = 64 + (side < 0 ? 0 : 256);
    leafClump(img, hx, 76, 13, rng);
    flowerDots(img, hx, 74, 10, 7, 6, FLOWERS, rng);
  }
  return save("plaza.png", img);
}

// ---------- garden clump ----------
function makeGarden() {
  const img = new Img(112, 58);
  const rng = mulberry32(0xfa11);
  img.ellipse(56, 45, 48, 9, mul(C.grassDark, 0.65), 90);
  for (const [cx, cy, r] of [[26, 32, 14], [56, 28, 17], [86, 32, 14]]) {
    leafClump(img, cx, cy, r, rng);
    flowerDots(img, cx, cy - 3, r * 0.9, r * 0.6, 12, FLOWERS, rng);
  }
  // pink hydrangea style highlights
  for (let i = 0; i < 18; i += 1) {
    const x = 8 + Math.floor(rng() * 96);
    const y = 16 + Math.floor(rng() * 26);
    img.set(x, y, rgb("#f27d96"));
    img.set(x + 1, y, rgb("#ffb1bf"));
  }
  return save("garden.png", img);
}

// ---------- palm tree ----------
function makePalm() {
  const img = new Img(112, 148);
  const rng = mulberry32(0x9a1f);
  // base grass/sand tuft
  img.ellipse(52, 138, 24, 8, mul(C.grassDark, 0.6), 100);
  leafClump(img, 40, 135, 10, rng);
  leafClump(img, 66, 135, 10, rng);
  // curved trunk: quadratic from base to crown
  const bx = 50;
  const by = 136;
  const tx = 64;
  const ty = 52;
  const ctrlx = 44;
  const ctrly = 88;
  for (let i = 0; i <= 100; i += 1) {
    const t = i / 100;
    const u = 1 - t;
    const x = Math.round(u * u * bx + 2 * u * t * ctrlx + t * t * tx);
    const y = Math.round(u * u * by + 2 * u * t * ctrly + t * t * ty);
    const half = Math.round(7 - 3.4 * t);
    for (let dx = -half; dx <= half; dx += 1) {
      let col = C.wood;
      if (dx <= -half + 1) col = C.woodLight;
      else if (dx >= half - 1) col = C.woodDark;
      if ((i + dx) % 7 === 0) col = mul(col, 0.78);
      img.set(x + dx, y, col);
    }
  }
  // fronds radiating from crown
  const cx = tx;
  const cy = ty;
  const fronds = [
    { a: -2.95, len: 46, droop: 22 },
    { a: -2.45, len: 48, droop: 18 },
    { a: -1.95, len: 44, droop: 12 },
    { a: -1.45, len: 40, droop: 8 },
    { a: -0.95, len: 42, droop: 10 },
    { a: -0.45, len: 44, droop: 18 },
    { a: -0.05, len: 42, droop: 22 },
    { a: 0.35, len: 38, droop: 24 },
  ];
  for (const f of fronds) {
    const ex = cx + Math.cos(f.a) * f.len;
    const ey = cy + Math.sin(f.a) * f.len * 0.55 + f.droop * 0.35;
    const mx = cx + Math.cos(f.a) * f.len * 0.55;
    const my = cy + Math.sin(f.a) * f.len * 0.4 - 4;
    const pts = [];
    for (let i = 0; i <= 34; i += 1) {
      const t = i / 34;
      const u = 1 - t;
      const x = u * u * cx + 2 * u * t * mx + t * t * ex;
      const y = u * u * cy + 2 * u * t * my + t * t * ey;
      pts.push([x, y]);
    }
    // stem
    for (let i = 0; i < pts.length; i += 1) {
      const [x, y] = pts[i];
      const t = i / pts.length;
      const r = Math.round(1.6 - t * 0.8);
      img.ellipse(x, y, r + 1, r + 1, C.grassDark);
      img.ellipse(x, y - 1, r, r, C.grass);
    }
    // leaflets
    for (let i = 3; i < pts.length; i += 2) {
      const [x, y] = pts[i];
      const [px, py] = pts[i - 1];
      const ang = Math.atan2(y - py, x - px);
      const t = i / pts.length;
      const L = Math.round(11 * (1 - t * 0.55));
      if (i % 4 === 0) {
        img.line(x, y, x + Math.cos(ang + 1.15) * L, y + Math.sin(ang + 1.15) * L * 0.7 + 2, C.grass);
        img.line(x, y - 1, x + Math.cos(ang + 1.15) * (L - 2), y + Math.sin(ang + 1.15) * (L - 2) * 0.7 + 1, C.grassHi);
      } else {
        img.line(x, y, x + Math.cos(ang - 1.15) * L, y + Math.sin(ang - 1.15) * L * 0.7 + 2, C.grass);
        img.line(x, y - 1, x + Math.cos(ang - 1.15) * (L - 2), y + Math.sin(ang - 1.15) * (L - 2) * 0.7 + 1, C.grassLight);
      }
    }
  }
  // crown + coconuts
  img.ellipse(cx, cy, 7, 6, C.grassDark);
  img.ellipse(cx - 1, cy - 1, 5, 4, C.grassLight);
  img.ellipse(cx + 3, cy + 4, 3.2, 3.2, C.woodDark);
  img.set(cx + 2, cy + 3, C.woodHi);
  img.ellipse(cx - 4, cy + 5, 3, 3, C.wood);
  img.set(cx - 5, cy + 4, C.woodLight);
  return save("palm.png", img);
}

// ---------- beach umbrella + lounge pair ----------
function makeBeachSet(roofName) {
  const R = ROOFS[roofName];
  const img = new Img(108, 88);
  const rng = mulberry32(0xbeac0 + roofName.length);
  // shadow
  img.ellipse(54, 76, 45, 7, C.ink, 55);
  // two loungers
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? 8 : 60;
    const x1 = x0 + 40;
    const backX = side < 0 ? x0 : x1;
    // frame legs
    img.line(x0 + 4, 70, x0 + 8, 77, C.woodDark);
    img.line(x1 - 4, 70, x1 - 8, 77, C.woodDark);
    // bed slats
    img.rect(x0, 60, 40, 6, C.ink);
    img.rect(x0 + 1, 60, 38, 4, C.woodLight);
    img.hline(x0 + 1, x1 - 2, 60, C.woodHi);
    for (let x = x0 + 3; x < x1 - 2; x += 5) img.vline(x, 61, 65, C.wood);
    // cushion stripe
    img.rect(x0 + 4, 57, 32, 4, R.base);
    img.hline(x0 + 4, x0 + 35, 57, R.light);
    for (let x = x0 + 8; x < x1 - 4; x += 10) img.vline(x, 57, 60, R.dark);
    // raised back rest at outer edge
    if (side < 0) {
      img.poly([
        [x0 + 2, 58],
        [x0 + 12, 58],
        [x0 + 7, 41],
        [x0 - 2, 44],
      ], C.woodDark);
      img.poly([
        [x0 + 3, 56],
        [x0 + 10, 56],
        [x0 + 5, 43],
        [x0 - 1, 45],
      ], R.light);
      img.line(x0 - 1, 45, x0 + 5, 43, C.creamHi);
    } else {
      img.poly([
        [x1 - 2, 58],
        [x1 - 12, 58],
        [x1 - 7, 41],
        [x1 + 2, 44],
      ], C.woodDark);
      img.poly([
        [x1 - 3, 56],
        [x1 - 10, 56],
        [x1 - 5, 43],
        [x1 + 1, 45],
      ], R.light);
      img.line(x1 + 1, 45, x1 - 5, 43, C.creamHi);
    }
  }
  // umbrella pole
  img.rect(53, 26, 3, 48, C.ink);
  img.rect(54, 27, 1, 46, C.woodLight);
  // canopy dome with alternating stripes
  const cx = 54;
  const cy = 34;
  const rx = 36;
  const ry = 24;
  for (let y = cy - ry; y <= cy + 4; y += 1) {
    for (let x = cx - rx; x <= cx + rx; x += 1) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy > 1 || y > cy + 3) continue;
      const north = y < cy;
      if (north && dx * dx + dy * dy < 0.78) continue; // open underside? keep dome solid
      const ang = Math.atan2(dy, dx);
      const stripe = Math.floor(((ang + Math.PI) / Math.PI) * 5) % 2;
      let col = stripe === 0 ? R.base : C.cream;
      if (dy < -0.55) col = mix(col, C.creamHi, 0.35);
      if (dx > 0.55) col = mul(col, 0.86);
      if (dx < -0.6) col = mix(col, R.light, 0.4);
      img.set(x, y, col);
    }
  }
  // solid dome fill (the loop skipped north interior, redo properly)
  for (let y = cy - ry; y <= cy + 3; y += 1) {
    for (let x = cx - rx; x <= cx + rx; x += 1) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const d = dx * dx + dy * dy;
      if (d > 1 || y > cy + 3) continue;
      const stripe = Math.floor((((Math.atan2(dy, dx) + Math.PI) / Math.PI) * 5) % 2);
      let col = stripe === 0 ? R.base : C.cream;
      if (dy < -0.55) col = mix(col, C.creamHi, 0.35);
      if (dx > 0.55) col = mul(col, 0.86);
      if (dx < -0.6) col = mix(col, R.light, 0.4);
      if (d > 0.93) col = R.dark;
      img.set(x, y, col);
    }
  }
  // scalloped rim
  for (let x = cx - rx; x <= cx + rx; x += 1) {
    const dx = (x - cx) / rx;
    if (Math.abs(dx) > 1) continue;
    const scallop = Math.round(cy + Math.sqrt(1 - dx * dx) * 4 + Math.sin(dx * 26) * 1.5);
    img.set(x, scallop, R.dark);
    img.set(x, scallop + 1, mul(R.dark, 0.8));
  }
  img.rect(cx - 1, cy - ry - 4, 3, 5, R.dark);
  img.set(cx, cy - ry - 5, C.antenna);
  return save(`beach-set-${roofName}.png`, img);
}

// ---------- resident sprites (64x80, anchor bottom-centre) ----------
function pixelGlyph(img, rows, x0, y0, scale, color, outline) {
  for (let y = 0; y < rows.length; y += 1) {
    for (let x = 0; x < rows[y].length; x += 1) {
      if (rows[y][x] !== "#") continue;
      for (let sy = 0; sy < scale; sy += 1) {
        for (let sx = 0; sx < scale; sx += 1) {
          if (outline) {
            img.set(x0 + x * scale + sx - 1, y0 + y * scale + sy, outline);
            img.set(x0 + x * scale + sx + 1, y0 + y * scale + sy, outline);
            img.set(x0 + x * scale + sx, y0 + y * scale + sy - 1, outline);
            img.set(x0 + x * scale + sx, y0 + y * scale + sy + 1, outline);
          }
        }
      }
    }
  }
  for (let y = 0; y < rows.length; y += 1) {
    for (let x = 0; x < rows[y].length; x += 1) {
      if (rows[y][x] !== "#") continue;
      for (let sy = 0; sy < scale; sy += 1) {
        for (let sx = 0; sx < scale; sx += 1) {
          img.set(x0 + x * scale + sx, y0 + y * scale + sy, color);
        }
      }
    }
  }
}
const GLYPH_Q = [
  ".####.",
  "##..##",
  "....##",
  "...##.",
  "..##..",
  "..##..",
  "......",
  "..##..",
];
const GLYPH_Z = [
  "#####",
  "...#.",
  "..#..",
  ".#...",
  "#####",
];

function drawRobotHead(img, cx, cy, opts = {}) {
  const rx = opts.rx ?? 14;
  const ry = opts.ry ?? 13;
  // helmet outline
  img.ellipse(cx, cy, rx, ry, C.ink);
  img.ellipse(cx, cy, rx - 1, ry - 1, C.white);
  // lower shading
  img.ellipse(cx + 1, cy + 4, rx - 4, ry - 5, C.whiteShade, 150);
  img.ellipse(cx - 3, cy - 4, rx * 0.55, ry * 0.42, rgb("#ffffff"), 190);
  // face screen
  img.ellipse(cx, cy + 1, rx * 0.64, ry * 0.52, C.ink);
  img.ellipse(cx, cy + 1, rx * 0.6, ry * 0.48, C.screen);
  // screen sheen
  img.hline(cx - 4, cx + 4, cy - 2, mix(C.screen, C.eye, 0.28));
  if (opts.closed) {
    img.hline(cx - 5, cx - 2, cy + 2, C.eye);
    img.hline(cx + 2, cx + 5, cy + 2, C.eye);
  } else {
    for (const ex of [cx - 4, cx + 4]) {
      img.rect(ex - 1, cy, 2, 4, C.eye);
      img.set(ex - 1, cy, C.eyeHi);
      img.set(ex, cy + 1, C.eyeHi);
    }
  }
  // blush
  img.rect(cx - rx + 1, cy + 3, 3, 2, C.blush);
  img.rect(cx + rx - 4, cy + 3, 3, 2, C.blush);
}
function drawAntenna(img, cx, cy) {
  // stem
  img.rect(cx - 1, cy, 2, 7, C.ink);
  img.rect(cx, cy, 1, 7, C.whiteShade);
  // ball
  img.ellipse(cx, cy - 3, 4, 4, C.ink);
  img.ellipse(cx, cy - 3, 3, 3, C.antenna);
  img.set(cx - 1, cy - 5, rgb("#ffe37a"));
  img.set(cx, cy - 6, rgb("#fff0a8"));
}
function drawRobotStanding(img, opts = {}) {
  const cx = 32;
  const yBase = 72;
  // shadow
  img.ellipse(cx, yBase - 1, 16, 4, C.ink, 60);
  // feet
  for (const fx of [cx - 8, cx + 2]) {
    img.roundRect(fx, yBase - 9, 7, 9, 3, C.ink);
    img.roundRect(fx + 1, yBase - 8, 5, 7, 2, C.white);
    img.hline(fx + 2, fx + 5, yBase - 2, C.whiteShade);
  }
  // body
  img.roundRect(cx - 11, 51, 22, 20, 7, C.ink);
  img.roundRect(cx - 10, 52, 20, 18, 6, C.white);
  img.rect(cx - 8, 66, 16, 3, C.whiteShade);
  img.rect(cx - 2, 57, 4, 2, C.eye);
  // arms
  for (const side of [-1, 1]) {
    const ax = side < 0 ? cx - 17 : cx + 10;
    const ay = 54 + (side > 0 ? 1 : 0);
    img.roundRect(ax, ay, 7, 15, 3, C.ink);
    img.roundRect(ax + 1, ay + 1, 5, 13, 2, C.white);
    img.vline(ax + 2, ay + 2, ay + 8, rgb("#ffffff"));
    img.hline(ax + 2, ax + 4, ay + 13, C.whiteShade);
  }
  drawAntenna(img, cx, 19);
  drawRobotHead(img, cx, 35);
}

function drawResidentWorking() {
  const img = new Img(64, 80);
  const cx = 32;
  img.ellipse(cx, 71, 20, 4, C.ink, 55);
  // chair/back? standing behind desk height
  img.roundRect(cx - 12, 49, 24, 20, 7, C.ink);
  img.roundRect(cx - 11, 50, 22, 18, 6, C.white);
  img.rect(cx - 9, 64, 18, 3, C.whiteShade);
  // arms resting toward laptop
  for (const side of [-1, 1]) {
    const ax = side < 0 ? cx - 18 : cx + 11;
    img.roundRect(ax, 56, 7, 12, 3, C.ink);
    img.roundRect(ax + 1, 57, 5, 10, 2, C.white);
  }
  drawAntenna(img, cx, 14);
  drawRobotHead(img, cx, 29, { ry: 12 });
  // laptop in front
  img.roundRect(16, 50, 32, 21, 3, C.ink);
  img.roundRect(17, 51, 30, 19, 2, rgb("#cfd6da"));
  img.rect(19, 52, 26, 15, rgb("#1d2b38"));
  img.rect(20, 53, 24, 13, rgb("#253849"));
  // code lines on screen
  for (let i = 0; i < 4; i += 1) {
    const y = 55 + i * 3;
    const len = [8, 13, 6, 10][i];
    img.hline(22, 22 + len, y, i === 1 ? C.eye : rgb("#8fc7d7"));
  }
  img.rect(19, 68, 26, 2, rgb("#aeb7bc"));
  img.hline(21, 43, 68, rgb("#e6ecef"));
  // hands on keyboard
  img.roundRect(14, 63, 7, 6, 2, C.ink);
  img.roundRect(15, 64, 5, 4, 2, C.white);
  img.roundRect(43, 63, 7, 6, 2, C.ink);
  img.roundRect(44, 64, 5, 4, 2, C.white);
  return save("resident-working.png", img);
}

function drawResidentIdle(name, questionColor) {
  const img = new Img(64, 80);
  // shadow/soft hammock contact
  img.ellipse(30, 68, 26, 5, C.ink, 45);
  // lying body horizontal (head left, feet right)
  const bodyY = 52;
  img.roundRect(26, bodyY, 30, 15, 7, C.ink);
  img.roundRect(27, bodyY + 1, 28, 13, 6, C.white);
  img.rect(29, bodyY + 11, 24, 3, C.whiteShade);
  // feet
  for (const fx of [50, 54]) {
    img.roundRect(fx, bodyY + 5, 6, 8, 3, C.ink);
    img.roundRect(fx + 1, bodyY + 6, 4, 6, 2, C.white);
  }
  // arm along belly
  img.roundRect(27, bodyY + 10, 14, 5, 2, C.ink);
  img.roundRect(28, bodyY + 11, 12, 3, 2, C.white);
  // antenna pointing left/top
  img.rect(14, 39, 7, 2, C.ink);
  img.rect(14, 40, 7, 1, C.whiteShade);
  img.ellipse(11, 39, 4, 4, C.ink);
  img.ellipse(11, 39, 3, 3, C.antenna);
  img.set(10, 38, rgb("#ffe37a"));
  // head, closed eyes
  drawRobotHead(img, 20, 50, { rx: 13, ry: 12, closed: true });
  // pillow under head
  img.ellipse(19, 62, 12, 4, C.creamLo, 170);
  // Zzz
  pixelGlyph(img, GLYPH_Z, 39, 16, 2, C.creamHi, C.ink);
  pixelGlyph(img, GLYPH_Z, 49, 24, 2, C.creamHi, C.ink);
  pixelGlyph(img, GLYPH_Z, 57, 31, 2, C.creamHi, C.ink);
  if (questionColor) {
    const dim = questionColor === rgb("#a8adb2");
    pixelGlyph(img, GLYPH_Q, 8, 8, 2, questionColor, dim ? rgb("#565b60") : C.redDark);
  }
  return save(name, img);
}

function drawResidentBlocked() {
  const img = new Img(64, 80);
  drawRobotStanding(img);
  // red question mark at upper right
  pixelGlyph(img, GLYPH_Q, 43, 4, 2, C.red, C.redDark);
  return save("resident-blocked.png", img);
}

function drawResidentDone() {
  const img = new Img(64, 80);
  const cx = 32;
  // water ripples
  img.hline(6, 58, 70, C.seaLight, 150);
  img.hline(10, 54, 73, C.foam, 170);
  img.set(12, 68, C.foam, 210);
  img.set(50, 68, C.foam, 210);
  // pink swim ring
  img.ellipse(cx, 60, 21, 11, C.ink);
  img.ellipse(cx, 60, 20, 10, C.pink);
  img.ellipse(cx, 59, 17, 7, C.pinkDark);
  img.ellipse(cx, 58, 14, 6, C.pink);
  img.ellipse(cx, 58, 9, 4, C.ink);
  img.ellipse(cx, 58, 8, 3, C.screen);
  img.ellipse(cx - 8, 56, 6, 2, rgb("#ff9cc4"), 190);
  // torso emerging
  img.roundRect(cx - 9, 49, 18, 12, 5, C.ink);
  img.roundRect(cx - 8, 50, 16, 10, 4, C.white);
  // arms over ring
  for (const side of [-1, 1]) {
    const ax = side < 0 ? cx - 20 : cx + 12;
    img.roundRect(ax, 55, 8, 7, 3, C.ink);
    img.roundRect(ax + 1, 56, 6, 5, 2, C.white);
  }
  drawAntenna(img, cx, 27);
  drawRobotHead(img, cx, 43, { rx: 13, ry: 12 });
  // water splash highlights on ring
  img.hline(11, 18, 63, C.creamHi, 190);
  img.hline(46, 53, 63, C.creamHi, 190);
  return save("resident-done.png", img);
}

// ---------- run ----------
const grass = makeGrass();
for (const name of Object.keys(ROOFS)) drawVillaTile(name);
makeReception();
makePlaza();
makeGarden();
makePalm();
for (const name of Object.keys(ROOFS)) makeBeachSet(name);
makeSand();
makeSea();
makeWaves();
drawResidentWorking();
drawResidentIdle("resident-idle.png", null);
drawResidentIdle("resident-idle-unknown.png", rgb("#a8adb2"));
drawResidentBlocked();
drawResidentDone();

console.log("generated resort assets in", OUT);
