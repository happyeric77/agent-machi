// Serves the repo locally and renders the resort preview composites through
// headless Chrome's real 2D canvas, saving PNGs under assets/resort/previews.
import http from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { launchChrome, connect } from "../scripts/cdp-chrome.mjs";

const ROOT = process.cwd();
const OUT = join(ROOT, "assets/resort/previews");
mkdirSync(OUT, { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png" };

const server = http.createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (path.includes("..")) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = readFileSync(join(ROOT, path));
    res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;

const jobs = [
  { query: "sheet=1", file: "asset-batch-1.png" },
  { query: "villas=10", file: "resort-10-villas.png" },
  { query: "villas=15", file: "resort-15-villas.png" },
];

const chrome = await launchChrome("resort-preview-");
try {
  const cdp = await connect(chrome.port);
  await cdp.send("Page.enable");
  for (const job of jobs) {
    await cdp.send("Page.navigate", {
      url: `http://127.0.0.1:${port}/tools/resort-preview.html?${job.query}`,
    });
    let size = null;
    for (let i = 0; i < 100 && !size; i += 1) {
      await new Promise((r) => setTimeout(r, 100));
      const result = await cdp.send("Runtime.evaluate", {
        expression:
          "window.__previewReady ? JSON.stringify(window.__previewSize) : null",
        returnByValue: true,
      });
      if (result.result?.value) size = JSON.parse(result.result.value);
    }
    if (!size) throw new Error(`preview did not become ready: ${job.query}`);
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: size.w,
      height: size.h,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await new Promise((r) => setTimeout(r, 120));
    const shot = await cdp.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: false,
    });
    const path = join(OUT, job.file);
    writeFileSync(path, Buffer.from(shot.data, "base64"));
    console.log(`wrote ${path} ${size.w}x${size.h}`);
  }
} finally {
  await chrome.close();
  server.close();
}
