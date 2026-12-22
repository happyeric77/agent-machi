import assert from "node:assert/strict";
import test from "node:test";
import { recolorSuit, suitMask, type PixelImage } from "../src/recolor.ts";

function makeImage(width: number, height: number): PixelImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

function put(image: PixelImage, x: number, y: number, rgba: [number, number, number, number]): void {
  image.data.set(rgba, (y * image.width + x) * 4);
}

function fill(
  image: PixelImage,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: [number, number, number, number],
): void {
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) put(image, x, y, rgba);
  }
}

function pixel(image: PixelImage, x: number, y: number): number[] {
  const offset = (y * image.width + x) * 4;
  return Array.from(image.data.slice(offset, offset + 4));
}

test("suit mask recolors only main-character light suit pixels", () => {
  const image = makeImage(24, 24);
  fill(image, 0, 0, 16, 23, [22, 31, 48, 255]);
  fill(image, 2, 2, 10, 12, [251, 249, 245, 255]);
  put(image, 3, 3, [220, 220, 220, 255]);
  fill(image, 2, 14, 10, 19, [30, 36, 56, 255]);
  fill(image, 12, 20, 14, 22, [250, 248, 244, 255]);
  fill(image, 11, 2, 15, 8, [253, 224, 239, 255]);
  fill(image, 18, 1, 22, 13, [255, 255, 255, 255]);

  const mask = suitMask(image);
  assert.equal(mask[2 * 24 + 2], 1);
  assert.equal(mask[3 * 24 + 3], 1);
  assert.equal(mask[14 * 24 + 2], 0);
  assert.equal(mask[20 * 24 + 12], 0);
  assert.equal(mask[3 * 24 + 12], 0);
  assert.equal(mask[5 * 24 + 20], 0);

  const visorBefore = pixel(image, 2, 14);
  const propBefore = pixel(image, 20, 5);
  recolorSuit(image, "hsl(120 58% 52%)", mask);
  const white = pixel(image, 2, 2);
  const shaded = pixel(image, 3, 3);
  assert.ok(white[1] > white[0] && white[1] > white[2]);
  assert.ok(shaded[1] > shaded[0]);
  assert.ok(shaded[1] < white[1]);
  assert.equal(white[3], 255);
  assert.deepEqual(pixel(image, 2, 14), visorBefore);
  assert.deepEqual(pixel(image, 20, 5), propBefore);
});
