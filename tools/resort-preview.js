// First-batch asset contact sheet and tiled resort composites for the
// issue #34 stop/go checkpoint. Draws with a real 2D canvas, pixel-crisp.
const ROOFS = ["teal", "coral", "mustard", "lavender", "mint"];
const NAMES = [
  "grass",
  "sand",
  "sea",
  "waves",
  ...ROOFS.map((r) => `villa-${r}`),
  "reception",
  "plaza",
  "garden",
  "palm",
  ...ROOFS.map((r) => `beach-set-${r}`),
  "resident-working",
  "resident-idle",
  "resident-idle-unknown",
  "resident-blocked",
  "resident-done",
];

const params = new URLSearchParams(location.search);
const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");
ctx.imageSmoothingEnabled = false;

async function load(name) {
  const img = new Image();
  img.src = `/assets/resort/${name}.png`;
  await img.decode();
  return img;
}

const assets = Object.fromEntries(
  await Promise.all(NAMES.map(async (name) => [name, await load(name)])),
);

function draw(ctx2, img, x, y, scale = 1) {
  ctx2.imageSmoothingEnabled = false;
  ctx2.drawImage(img, Math.round(x), Math.round(y), img.width * scale, img.height * scale);
}

function drawSheet() {
  const W = 1400;
  const H = 1060;
  canvas.width = W;
  canvas.height = H;
  ctx.fillStyle = "#1f2b32";
  ctx.fillRect(0, 0, W, H);
  const label = (text, x, y) => {
    ctx.fillStyle = "#f4e2b9";
    ctx.font = "600 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(text, x, y);
  };
  const caption = (text, x, y) => {
    ctx.fillStyle = "#9fb3b8";
    ctx.font = "13px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(text, x, y);
  };

  ctx.fillStyle = "#f6f4ee";
  ctx.font = "700 28px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText("Resort pixel-art asset batch 1", 40, 48);
  caption("23 deterministic PNG tiles and sprites in assets/resort — shown at 1x unless noted", 40, 76);

  // Row 1: five cutaway villas, native scale.
  ROOFS.forEach((roof, i) => {
    const x = 62 + i * 262;
    draw(ctx, assets[`villa-${roof}`], x, 104);
    label(`villa-${roof} 216x168`, x, 292);
  });

  // Row 2: shared landmarks and nature.
  let x = 52;
  const y2 = 346;
  draw(ctx, assets.reception, x, y2 + 10);
  label("reception 128x116", x, y2 + 160);
  x += 166;
  draw(ctx, assets.plaza, x, y2);
  label("plaza 384x152", x, y2 + 160);
  x += 426;
  draw(ctx, assets.palm, x, y2);
  label("palm 112x148", x, y2 + 160);
  x += 146;
  draw(ctx, assets.garden, x, y2 + 40);
  label("garden 112x58", x, y2 + 160);
  x += 148;
  draw(ctx, assets["beach-set-teal"], x, y2 + 40);
  label("beach-set-* 108x88", x, y2 + 160);

  // Row 3: five color-matched umbrellas/loungers and seamless ground tiles.
  ROOFS.forEach((roof, i) => {
    const bx = 62 + i * 180;
    draw(ctx, assets[`beach-set-${roof}`], bx, 548);
    label(`beach-set-${roof}`, bx, 648);
  });
  const ground = ["grass", "sand", "sea", "waves"];
  const gy = 548;
  ground.forEach((name, i) => {
    const gx = 970 + (i % 2) * 190;
    const gyy = gy + Math.floor(i / 2) * 120;
    draw(ctx, assets[name], gx, gyy);
    caption(`${name} ${assets[name].width}x${assets[name].height}`, gx, gyy + assets[name].height + 16);
  });

  // Row 4: resident sprites at 2x for inspection.
  const sprites = [
    "resident-working",
    "resident-idle",
    "resident-idle-unknown",
    "resident-blocked",
    "resident-done",
  ];
  sprites.forEach((name, i) => {
    const sx = 62 + i * 174;
    ctx.fillStyle = "#5a9642";
    ctx.fillRect(sx - 8, 700, 148, 222);
    draw(ctx, assets[name], sx + 6, 712, 2);
    label(name.replace("resident-", ""), sx, 952);
    caption(`${assets[name].width}x${assets[name].height} @2x`, sx, 972);
  });

  // Tiny tile-seam swatch: grass tiled 3x2 at native scale.
  ctx.fillStyle = "#10171b";
  ctx.fillRect(990, 794, 340, 236);
  for (let ry = 0; ry < 2; ry += 1) {
    for (let rx = 0; rx < 3; rx += 1) {
      draw(ctx, assets.grass, 1006 + rx * 108, 820 + ry * 84);
    }
  }
  caption("grass 3x2 seamless swatch", 1006, 1010);
  window.__previewSize = { w: W, h: H };
}

function composite(villas) {
  const W = 1080;
  const COLS = 5;
  const rows = Math.ceil(villas / COLS);
  const TILE_W = 216;
  const TILE_H = 168;
  const ROW_PITCH = 156;
  const LOWER_H = 312;
  const B = rows * ROW_PITCH;
  const H = B + LOWER_H;
  canvas.width = W;
  canvas.height = H;
  ctx.imageSmoothingEnabled = false;
  const pattern = (img) => ctx.createPattern(img, "repeat");

  // Seamless grass base across the whole canvas.
  ctx.fillStyle = pattern(assets.grass);
  ctx.fillRect(0, 0, W, H);

  // Wavy pixel-stepped sand band.
  const sandTop = (x) => B + 128 + Math.round(Math.sin(x / 61) * 4 + Math.sin(x / 23) * 2);
  ctx.fillStyle = pattern(assets.sand);
  for (let x = 0; x < W; x += 8) {
    const y = sandTop(x);
    ctx.fillRect(x, y, 8, H - y);
  }
  // sunlit lip on the grass/sand border
  for (let x = 0; x < W; x += 8) {
    const y = sandTop(x);
    ctx.fillStyle = "#f5dda3";
    ctx.fillRect(x, y, 8, 3);
    ctx.fillStyle = "#cda965";
    if ((x / 8) % 3 === 0) ctx.fillRect(x + 2, y + 3, 4, 2);
  }

  // Wavy pixel-stepped sea band.
  const seaTop = (x) => B + 236 + Math.round(Math.sin(x / 73 + 1.4) * 5 + Math.sin(x / 31) * 2);
  ctx.fillStyle = pattern(assets.sea);
  for (let x = 0; x < W; x += 8) {
    const y = seaTop(x);
    ctx.fillRect(x, y, 8, H - y);
  }
  // foam lip and translatable wave overlay
  ctx.fillStyle = "#e9fbf5";
  for (let x = 0; x < W; x += 8) {
    const y = seaTop(x);
    ctx.fillRect(x, y, 8, 2);
    if ((x / 8) % 3 === 0) ctx.fillRect(x + 4, y + 2, 4, 2);
  }
  ctx.fillStyle = "#73d0cd";
  for (let x = 0; x < W; x += 8) {
    const y = seaTop(x);
    if ((x / 8) % 2 === 0) ctx.fillRect(x, y + 4, 8, 1);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, B + 246, W, 22);
  ctx.clip();
  ctx.fillStyle = pattern(assets.waves);
  ctx.fillRect(0, B + 246, W, 22);
  ctx.restore();

  // Villa grid. Row pitch overlaps the grass margins to hide vertical seams.
  for (let i = 0; i < villas; i += 1) {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const roof = ROOFS[col];
    draw(ctx, assets[`villa-${roof}`], col * TILE_W, row * ROW_PITCH);
  }

  // Flower gardens flanking the plaza and peeking between rows.
  draw(ctx, assets.garden, 228, B + 94);
  draw(ctx, assets.garden, 740, B + 94);
  draw(ctx, assets.garden, 118, B + 12);
  draw(ctx, assets.garden, 850, B + 12);

  // Palms framing both sides of the plaza.
  draw(ctx, assets.palm, 2, B + 30);
  draw(ctx, assets.palm, 108, B + 62);
  draw(ctx, assets.palm, 860, B + 62);
  draw(ctx, assets.palm, 966, B + 30);

  // Central plaza and thatched reception desk.
  draw(ctx, assets.plaza, 348, B + 16);
  draw(ctx, assets.reception, 476, B + 38);

  // Five color-matched beach sets, one per villa column.
  for (let col = 0; col < COLS; col += 1) {
    const roof = ROOFS[col];
    draw(ctx, assets[`beach-set-${roof}`], col * 216 + 54, B + 156);
  }

  // Frozen eight-resident reference composition from the golden sample.
  // 3 working: (r1,c1) teal, (r1,c4) lavender, (r2,c1) teal.
  // 2 idle: (r1,c2) coral, (r2,c4) lavender.
  const villaOrigin = (row, col) => [col * TILE_W, row * ROW_PITCH];
  for (const [row, col] of [
    [0, 0],
    [0, 3],
    [1, 0],
  ]) {
    const [vx, vy] = villaOrigin(row, col);
    draw(ctx, assets["resident-working"], vx + 36, vy + 66);
  }
  for (const [row, col] of [
    [0, 1],
    [1, 3],
  ]) {
    const [vx, vy] = villaOrigin(row, col);
    draw(ctx, assets["resident-idle"], vx + 116, vy + 62);
  }
  // 1 blocked at reception.
  draw(ctx, assets["resident-blocked"], 508, B + 92);
  // 2 done swimming in the sea.
  draw(ctx, assets["resident-done"], 232, H - 94);
  draw(ctx, assets["resident-done"], 784, H - 94);

  window.__previewSize = { w: W, h: H };
}

if (params.get("sheet") === "1") {
  drawSheet();
} else {
  const villas = Number(params.get("villas") || "10");
  composite(villas);
}

window.__previewReady = true;
