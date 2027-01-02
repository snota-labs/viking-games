#!/usr/bin/env node
/**
 * Reusable Viking Games Playwright E2E, Ergonomics, Feedback Contract & Motion Filmstrip QA Harness.
 *
 * Serves `dist/` locally under `/viking-games/` (matching live Caddy routing), runs a single
 * RAM-safe headless Chromium instance, verifies functional flows + DOM/touch geometry + Feedback
 * API schema across locales (`en`, `nb`, `de`) and viewports (iPhone portrait, iPhone Max portrait,
 * iPad landscape, phone landscape rotate prompt), and optionally captures visual QA screenshots
 * and 6-frame motion filmstrip contact sheets for kinematics inspection.
 *
 * Usage:
 *   node scripts/qa-verify.mjs [--screenshots] [--filmstrip[=game1,game2]] [--out /tmp/viking-qa]
 */

import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const BASE_PATH = '/viking-games';

const ALL_GAMES = [
  'sea-serpent',
  'fjord-hockey',
  'shield-bash',
  'longboat-drums',
  'feast-grab',
  'axe-toss',
  'sled-dash',
  'rune-run',
  'puffin-pop',
  'rune-echo',
];
const ALL_LOCALES = ['en', 'nb', 'de'];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
};

function parseArgs(argv) {
  const opts = {
    screenshots: false,
    filmstripGames: [],
    outDir: '/tmp/viking-qa',
    locales: ALL_LOCALES,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--screenshots') {
      opts.screenshots = true;
    } else if (arg === '--filmstrip') {
      opts.filmstripGames = [
        'longboat-drums',
        'shield-bash',
        'sled-dash',
        'rune-run',
        'puffin-pop',
        'rune-echo',
      ];
    } else if (arg.startsWith('--filmstrip=')) {
      opts.filmstripGames = arg
        .slice('--filmstrip='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === '--out' && argv[i + 1]) {
      opts.outDir = path.resolve(argv[++i]);
    } else if (arg.startsWith('--out=')) {
      opts.outDir = path.resolve(arg.slice('--out='.length));
    } else if (arg.startsWith('--locales=')) {
      opts.locales = arg
        .slice('--locales='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return opts;
}

function loadPlaywright() {
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync('/opt/playwright-browsers')) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/playwright-browsers';
  }
  const req = createRequire(import.meta.url);
  const candidates = [
    process.env.NODE_PATH ? path.join(process.env.NODE_PATH, 'playwright') : null,
    '/opt/playwright/node_modules/playwright',
    'playwright',
  ].filter(Boolean);

  for (const modPath of candidates) {
    try {
      return req(modPath);
    } catch {
      // Try next candidate
    }
  }
  throw new Error(
    'Playwright not found. Set NODE_PATH=/opt/playwright/node_modules or install playwright.',
  );
}

function assert(cond, message) {
  if (!cond) {
    throw new Error(`QA Assertion Failed: ${message}`);
  }
}

function startStaticServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      let pathname = reqUrl.pathname;

      if (pathname === BASE_PATH) {
        res.writeHead(302, { Location: `${BASE_PATH}/` });
        res.end();
        return;
      }

      if (!pathname.startsWith(`${BASE_PATH}/`)) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
        return;
      }

      let relPath;
      try {
        relPath = decodeURIComponent(pathname.slice(`${BASE_PATH}/`.length));
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Bad request');
        return;
      }
      if (!relPath || relPath.endsWith('/')) {
        relPath = path.join(relPath, 'index.html');
      }
      const absPath = path.resolve(distDir, relPath);
      if (!absPath.startsWith(distDir + path.sep) && absPath !== distDir) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
        return;
      }

      fs.readFile(absPath, (err, data) => {
        if (err) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('Not found');
          return;
        }
        const ext = path.extname(absPath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
        res.end(data);
      });
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${port}${BASE_PATH}/`,
      });
    });
  });
}

function validateFeedbackRequest(req, { expectScreenshot }) {
  const headers = req.headers();
  const contentType = headers['content-type'] ?? '';
  assert(
    contentType.toLowerCase().includes('application/json'),
    `Feedback Content-Type must be application/json, got: ${contentType}`,
  );
  const customHeaders = Object.keys(headers).filter((h) => h.startsWith('x-'));
  assert(
    customHeaders.length === 0,
    `Feedback request must not send custom x-* headers, got: ${customHeaders.join(', ')}`,
  );

  const rawBody = req.postData() ?? '';
  assert(
    Buffer.byteLength(rawBody, 'utf8') <= 750 * 1024,
    `Feedback raw JSON body exceeds 750 KB (${Buffer.byteLength(rawBody, 'utf8')} B)`,
  );
  const body = JSON.parse(rawBody);
  const keys = Object.keys(body).sort();
  assert(
    JSON.stringify(keys) === JSON.stringify(['category', 'context', 'message', 'screenshot_png_b64']),
    `Feedback payload keys mismatch: ${JSON.stringify(keys)}`,
  );
  assert(body.category === 'other', `Expected feedback category 'other', got ${body.category}`);
  assert(
    typeof body.message === 'string' && body.message.length <= 300,
    `Feedback message invalid or >300 chars (${String(body.message).length})`,
  );
  assert(
    typeof body.context === 'object' && body.context !== null && !Array.isArray(body.context),
    'Feedback context must be a plain JSON object',
  );
  const ctxBytes = Buffer.byteLength(JSON.stringify(body.context), 'utf8');
  assert(ctxBytes <= 4096, `Feedback context exceeds 4096 bytes (${ctxBytes})`);
  assert(typeof body.screenshot_png_b64 === 'string', 'screenshot_png_b64 must be a string');

  if (expectScreenshot) {
    assert(
      body.screenshot_png_b64.length > 100 && body.screenshot_png_b64.length <= 700_000,
      `Expected valid gameplay screenshot_png_b64 length (100..700000), got ${body.screenshot_png_b64.length}`,
    );
    assert(
      body.screenshot_png_b64.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(body.screenshot_png_b64),
      'screenshot_png_b64 failed strict base64 format check',
    );
    const decoded = Buffer.from(body.screenshot_png_b64, 'base64');
    assert(decoded.length <= 500 * 1024, `Decoded PNG exceeds 500 KB (${decoded.length} B)`);
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert(
      decoded.subarray(0, 8).equals(pngMagic),
      'screenshot_png_b64 does not decode to a valid PNG header',
    );
    return { decodedBytes: decoded.length, ctxBytes };
  } else {
    assert(
      body.screenshot_png_b64 === '',
      `Expected empty screenshot_png_b64 from Hub, got length ${body.screenshot_png_b64.length}`,
    );
    return { decodedBytes: 0, ctxBytes };
  }
}

async function checkViewportIntegrity(page, label) {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const canvas = document.querySelector('canvas.vg-canvas') ?? document.querySelector('canvas');
    const canvasRect = canvas ? canvas.getBoundingClientRect() : null;
    const overflowContainers = [];
    for (const sel of ['.vg-hub', '.vg-modal']) {
      for (const el of document.querySelectorAll(sel)) {
        const st = window.getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        if (el.scrollWidth > el.clientWidth + 1) {
          overflowContainers.push(`${sel}(${el.scrollWidth}>${el.clientWidth})`);
        }
      }
    }
    return {
      innerW: window.innerWidth,
      innerH: window.innerHeight,
      scrollW: doc.scrollWidth,
      clientW: doc.clientWidth,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      canvasW: canvasRect ? Math.round(canvasRect.width) : 0,
      canvasH: canvasRect ? Math.round(canvasRect.height) : 0,
      overflowContainers,
    };
  });
  assert(
    metrics.scrollW <= metrics.clientW + 1,
    `[${label}] Horizontal overflow: scrollWidth=${metrics.scrollW} > clientWidth=${metrics.clientW}`,
  );
  assert(
    metrics.overflowContainers.length === 0,
    `[${label}] Container horizontal overflow: ${metrics.overflowContainers.join(', ')}`,
  );
  assert(
    Math.abs(metrics.scrollX) <= 1 && Math.abs(metrics.scrollY) <= 1,
    `[${label}] Unexpected page scroll drift: (${metrics.scrollX}, ${metrics.scrollY})`,
  );
  assert(
    metrics.canvasW >= metrics.innerW - 2 && metrics.canvasH >= metrics.innerH - 2,
    `[${label}] Canvas does not fill viewport (${metrics.canvasW}x${metrics.canvasH} vs ${metrics.innerW}x${metrics.innerH})`,
  );
}

async function checkNoButtonOverlaps(page, containerSelector, itemSelector, label) {
  const issues = await page.evaluate(
    ({ cSel, iSel }) => {
      const container = document.querySelector(cSel);
      if (!container) return [`Missing container ${cSel}`];
      const els = Array.from(container.querySelectorAll(iSel)).filter((el) => {
        const style = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      });
      const errs = [];
      const rects = els.map((el) => ({
        text: (el.textContent ?? '').trim().slice(0, 28),
        r: el.getBoundingClientRect(),
      }));
      for (let i = 0; i < rects.length; i++) {
        const a = rects[i];
        if (a.r.left < -1 || a.r.right > window.innerWidth + 1) {
          errs.push(`Clipped horizontally: "${a.text}" [${Math.round(a.r.left)}..${Math.round(a.r.right)}]`);
        }
        if (a.r.width < 32 || a.r.height < 32) {
          errs.push(`Too small touch target (${Math.round(a.r.width)}x${Math.round(a.r.height)}): "${a.text}"`);
        }
        for (let j = i + 1; j < rects.length; j++) {
          const b = rects[j];
          const overlapX = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
          const overlapY = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
          if (overlapX > 2 && overlapY > 2) {
            errs.push(`Overlap (${Math.round(overlapX)}x${Math.round(overlapY)}px): "${a.text}" vs "${b.text}"`);
          }
        }
      }
      return errs;
    },
    { cSel: containerSelector, iSel: itemSelector },
  );
  assert(issues.length === 0, `[${label}] UI geometry issues:\n  - ${issues.join('\n  - ')}`);
}

async function checkHudControlGeometry(page, { expectPortrait2P, label }) {
  const result = await page.evaluate((isPortrait2P) => {
    const visibleRect = (el) => {
      if (!el || el.hidden) return null;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) {
        return null;
      }
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 ? r : null;
    };

    const hudNodes = Array.from(
      document.querySelectorAll(
        '.vg-score-chip, .vg-hud-timer, .vg-hud-cup-pill, .vg-frenzy-pill, .vg-hud-btn',
      ),
    );
    const controlNodes = Array.from(
      document.querySelectorAll('.vg-corner-pad, .vg-joy-pad, .vg-lane-btn'),
    );

    const hudRects = hudNodes
      .map((el) => ({ cls: el.className, r: visibleRect(el) }))
      .filter((x) => x.r !== null);
    const controlRects = controlNodes
      .map((el) => ({
        seat: el.getAttribute('data-seat-pad') ?? el.getAttribute('data-seat-joystick') ?? '?',
        cls: el.className,
        r: visibleRect(el),
      }))
      .filter((x) => x.r !== null);

    const issues = [];
    for (let i = 0; i < hudRects.length; i++) {
      const h = hudRects[i];
      if (h.r.left < -1 || h.r.right > window.innerWidth + 1) {
        issues.push(`HUD element clipped horizontally (${h.cls})`);
      }
      for (let j = i + 1; j < hudRects.length; j++) {
        const other = hudRects[j];
        const ox = Math.min(h.r.right, other.r.right) - Math.max(h.r.left, other.r.left);
        const oy = Math.min(h.r.bottom, other.r.bottom) - Math.max(h.r.top, other.r.top);
        if (ox > 2 && oy > 2) {
          issues.push(`HUD (${h.cls}) overlaps HUD (${other.cls}) by ${Math.round(ox)}x${Math.round(oy)}px`);
        }
      }
      for (const c of controlRects) {
        const ox = Math.min(h.r.right, c.r.right) - Math.max(h.r.left, c.r.left);
        const oy = Math.min(h.r.bottom, c.r.bottom) - Math.max(h.r.top, c.r.top);
        if (ox > 2 && oy > 2) {
          issues.push(
            `HUD (${h.cls}) overlaps seat ${c.seat} control by ${Math.round(ox)}x${Math.round(oy)}px`,
          );
        }
      }
    }

    for (let i = 0; i < controlRects.length; i++) {
      const a = controlRects[i];
      if (a.r.width < 42 || a.r.height < 42) {
        issues.push(`Control seat ${a.seat} below 42px touch floor (${Math.round(a.r.width)}x${Math.round(a.r.height)})`);
      }
      if (a.r.left < -2 || a.r.right > window.innerWidth + 2 || a.r.top < -2 || a.r.bottom > window.innerHeight + 2) {
        issues.push(`Control seat ${a.seat} clipped outside viewport`);
      }
      for (let j = i + 1; j < controlRects.length; j++) {
        const b = controlRects[j];
        const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (ox > 2 && oy > 2) {
          issues.push(`Control seat ${a.seat} overlaps seat ${b.seat}`);
        }
      }
    }

    if (isPortrait2P) {
      if (controlRects.length !== 2) {
        issues.push(`2P portrait expected exactly 2 seat controls, found ${controlRects.length}`);
      } else {
        const p1 = controlRects.find((c) => c.seat === '0');
        const p2 = controlRects.find((c) => c.seat === '1');
        if (p1 && p2) {
          const p1Cy = (p1.r.top + p1.r.bottom) / 2;
          const p2Cy = (p2.r.top + p2.r.bottom) / 2;
          if (p1Cy <= window.innerHeight * 0.55) {
            issues.push(`2P portrait P1 control not in bottom half (cy=${Math.round(p1Cy)})`);
          }
          if (p2Cy >= window.innerHeight * 0.45) {
            issues.push(`2P portrait P2 control not in top half (cy=${Math.round(p2Cy)})`);
          }
        }
      }
    }

    return { issues, controlCount: controlRects.length };
  }, expectPortrait2P);

  assert(
    result.issues.length === 0,
    `[${label}] HUD/Control geometry issues:\n  - ${result.issues.join('\n  - ')}`,
  );
}

async function captureMotionFilmstrip(page, gameId, outPath) {
  // Launch game in 1P portrait, advance into active action, then capture 6 evenly spaced frames
  await page.evaluate(() => {
    window.__VIKING_TEST__?.setSeed(4242);
  });
  await page.locator(`[data-game-id="${gameId}"]`).click();
  await page.evaluate(() => window.__VIKING_TEST__?.skipHint());

  // Warm up into lively gameplay (short warmup for shield-bash & rune-echo so frame 0 captures Watch/poise)
  const warmupFrames = gameId === 'shield-bash' || gameId === 'rune-echo' ? 20 : 90;
  await page.evaluate((n) => window.__VIKING_TEST__?.stepFrames(n), warmupFrames);

  const frameStep =
    gameId === 'longboat-drums'
      ? 8
      : gameId === 'sled-dash' || gameId === 'rune-run' || gameId === 'puffin-pop'
        ? 10
        : gameId === 'rune-echo'
          ? 20
          : 16;
  const frameB64s = [];
  const holdPad =
    gameId === 'sled-dash' || gameId === 'shield-bash'
      ? page.locator('[data-seat-pad="0"]')
      : null;
  const holdPadBox = holdPad ? await holdPad.boundingBox() : null;
  for (let i = 0; i < 6; i++) {
    if (gameId === 'sled-dash' && holdPadBox) {
      if (i === 1) {
        await page.mouse.move(
          holdPadBox.x + holdPadBox.width / 2,
          holdPadBox.y + holdPadBox.height / 2,
        );
        await page.mouse.down();
      } else if (i === 3) {
        await page.mouse.up();
      }
    } else if (gameId === 'shield-bash' && holdPadBox) {
      if (i === 1) {
        await page.mouse.move(
          holdPadBox.x + holdPadBox.width / 2,
          holdPadBox.y + holdPadBox.height / 2,
        );
        await page.mouse.down();
      } else if (i === 4) {
        await page.mouse.up();
      }
    } else if (gameId === 'rune-run') {
      if (i === 1) {
        await page.locator('[data-lane-action="right"]').click();
      } else if (i === 2) {
        await page.locator('[data-lane-action="jump"]').click();
      } else if (i === 4) {
        await page.locator('[data-lane-action="left"]').click();
      }
    } else if (gameId === 'puffin-pop') {
      // Tap across actual 3x3 portrait burrow positions so filmstrip captures pop, catch sparkles & ripples
      if (i === 2) {
        await page.mouse.click(195, 432);
      } else if (i === 4) {
        await page.mouse.click(82, 326);
        await page.mouse.click(308, 538);
      }
    } else if (gameId === 'rune-echo') {
      // With seed=4242, Wave 1 sequence is [2 (bottom-left Pine), 1 (top-right Wave)].
      // Frames 0-2 capture Watch notes + Aurora Firefly; frame 3 enters Echo; frames 4-5 tap [2, 1] for Clear!
      if (i === 4) {
        await page.mouse.click(110, 520);
      } else if (i === 5) {
        await page.mouse.click(280, 355);
      }
    }
    if (i > 0) {
      await page.evaluate((step) => window.__VIKING_TEST__?.stepFrames(step), frameStep);
    }
    const buf = await page.screenshot({ type: 'png' });
    frameB64s.push({
      label: `t+${Math.round(((i * frameStep) / 60) * 1000)}ms (f+${i * frameStep})`,
      b64: buf.toString('base64'),
    });
  }
  if ((gameId === 'sled-dash' || gameId === 'shield-bash') && holdPadBox) {
    await page.mouse.up();
  }

  // Stitch the 6 frames into a clean 3x2 labeled contact sheet via offscreen Canvas inside Chromium
  const stitchedB64 = await page.evaluate(
    async ({ frames, title }) => {
      const imgs = await Promise.all(
        frames.map(
          (f) =>
            new Promise((resolve, reject) => {
              const img = new Image();
              img.onload = () => resolve({ img, label: f.label });
              img.onerror = reject;
              img.src = `data:image/png;base64,${f.b64}`;
            }),
        ),
      );
      const cols = 3;
      const rows = 2;
      const tileW = 260;
      const aspect = imgs[0].img.height / Math.max(1, imgs[0].img.width);
      const tileH = Math.round(tileW * aspect);
      const pad = 14;
      const headerH = 44;
      const labelH = 26;

      const canvas = document.createElement('canvas');
      canvas.width = cols * tileW + (cols + 1) * pad;
      canvas.height = headerH + rows * (tileH + labelH) + (rows + 1) * pad;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#182230';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '#FFF5DF';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText(`Motion Filmstrip: ${title}`, pad, 29);

      imgs.forEach(({ img, label }, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x = pad + col * (tileW + pad);
        const y = headerH + pad + row * (tileH + labelH + pad);
        ctx.drawImage(img, x, y, tileW, tileH);
        ctx.strokeStyle = '#F6C343';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, tileW, tileH);
        ctx.fillStyle = '#E8F2FA';
        ctx.font = 'bold 14px monospace';
        ctx.fillText(label, x + 6, y + tileH + 18);
      });

      return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
    },
    { frames: frameB64s, title: gameId },
  );

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, Buffer.from(stitchedB64, 'base64'));

  // Return cleanly to Hub
  await page.locator('[data-action="pause"]').click();
  await page.locator('[data-action="home"]').click();
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  assert(
    fs.existsSync(path.join(DIST_DIR, 'index.html')),
    'dist/index.html missing — run `npm run build` first.',
  );

  if (opts.screenshots || opts.filmstripGames.length > 0) {
    fs.mkdirSync(opts.outDir, { recursive: true });
  }

  const playwright = loadPlaywright();
  const { server, baseUrl } = await startStaticServer(DIST_DIR);
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const loadedAudioWavs = new Set();
  let feedbackPosts = [];
  let feedbackRouteMode = 'ok';
  let allowExpectedFeedbackFaultConsole = false;
  let browser;

  try {
    browser = await playwright.chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });

    const attachGuards = (page) => {
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const text = msg.text();
          if (
            allowExpectedFeedbackFaultConsole &&
            /400 \(Bad Request\)|503 \(Service Unavailable\)|ERR_INTERNET_DISCONNECTED/.test(text)
          ) {
            return;
          }
          consoleErrors.push(text);
        }
      });
      page.on('pageerror', (err) => {
        pageErrors.push(String(err));
      });
      page.on('response', (res) => {
        const url = res.url();
        if (res.status() === 200 && /(?:drum|splash|whoosh|crash|bonk|chime)-.*\.wav($|\?)/.test(url)) {
          loadedAudioWavs.add(url.split('/').pop() ?? url);
        }
        if (res.status() >= 400 && !url.includes('/api/feedback')) {
          failedRequests.push(`${res.status()} ${url}`);
        }
      });
    };

    const routeFeedback = async (page) => {
      await page.route('**/viking-games/api/feedback', async (route) => {
        const req = route.request();
        if (feedbackRouteMode === 'abort') {
          await route.abort('internetdisconnected');
          return;
        }
        if (feedbackRouteMode === 'error-once') {
          feedbackRouteMode = 'ok';
          await route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false }),
          });
          return;
        }
        if (feedbackRouteMode === '503') {
          await route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false }),
          });
          return;
        }
        feedbackPosts.push(req);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true }),
        });
      });
    };

    // ------------------------------------------------------------------
    // 1. iPhone Portrait (390x844): Hub, Locales, Player Filter, Feedback
    // ------------------------------------------------------------------
    const portraitCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const page = await portraitCtx.newPage();
    attachGuards(page);
    await routeFeedback(page);

    await page.goto(`${baseUrl}?lang=en`, { waitUntil: 'networkidle' });
    await checkViewportIntegrity(page, 'Hub portrait 390x844 en');

    // Verify all 7 illustrated Hub card banners decoded cleanly with crisp 16:9 dimensions
    const cardArtStatus = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('.vg-card-thumb-img'));
      return imgs.map((el) => {
        const img = el;
        return {
          complete: img.complete,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
        };
      });
    });
    assert(
      cardArtStatus.length === 10,
      `Expected 10 illustrated Hub card images, got ${cardArtStatus.length}`,
    );
    for (const [idx, st] of cardArtStatus.entries()) {
      assert(
        st.complete && st.naturalWidth >= 700 && st.naturalHeight >= 400,
        `Hub card image #${idx} failed to load cleanly: ${JSON.stringify(st)}`,
      );
    }

    // Verify player-count filtering on Hub: 1P => 10 cards, 2P => 9 cards, 3P/4P => 6 cards
    for (const [players, expectedCards] of [
      [1, 10],
      [2, 9],
      [3, 6],
      [4, 6],
      [1, 10],
    ]) {
      await page.locator(`[data-players="${players}"]`).click();
      const count = await page.locator('.vg-game-card').count();
      assert(
        count === expectedCards,
        `Hub ${players}P expected ${expectedCards} cards, got ${count}`,
      );
    }

    // Verify all 3 locales on Hub with zero overflow/clipping/overlap
    for (const loc of opts.locales) {
      await page.evaluate((l) => window.__VIKING_TEST__?.setLocale(l), loc);
      await checkViewportIntegrity(page, `Hub portrait ${loc}`);
      await checkNoButtonOverlaps(page, '.vg-hub-header', 'button', `Hub header ${loc}`);
      await checkNoButtonOverlaps(page, '.vg-setup-row', 'button', `Hub setup ${loc}`);
      await checkNoButtonOverlaps(page, '.vg-game-grid', '.vg-game-card', `Hub grid ${loc}`);
      if (opts.screenshots) {
        await page.screenshot({ path: path.join(opts.outDir, `hub-portrait-${loc}.png`) });
      }
    }
    await page.evaluate(() => window.__VIKING_TEST__?.setLocale('en'));

    // Hub Feedback API contract + error retry without re-focusing textarea + offline auto-queue flush
    feedbackPosts = [];
    await page.locator('[data-action="open-feedback"]').click();
    assert(
      await page.locator('[data-action="submit-feedback"]').isDisabled(),
      'Hub Feedback submit must be disabled while message is empty',
    );
    if (opts.screenshots) {
      await page.screenshot({ path: path.join(opts.outDir, 'feedback-modal-portrait.png') });
    }
    await page.locator('.vg-textarea').fill('QA harness verification note from Hub');

    // Simulate non-queueable 400 error, then verify clicking Send again works immediately WITHOUT touching textarea
    feedbackRouteMode = 'error-once';
    allowExpectedFeedbackFaultConsole = true;
    await page.locator('[data-action="submit-feedback"]').click();
    await page.locator('.vg-feedback-status.is-error').waitFor({ state: 'visible', timeout: 3000 });
    allowExpectedFeedbackFaultConsole = false;
    assert(
      !(await page.locator('[data-action="submit-feedback"]').isDisabled()),
      'Feedback Send button must re-enable cleanly after error',
    );
    await page.locator('[data-action="submit-feedback"]').click();
    await page.locator('.vg-toast').waitFor({ state: 'visible', timeout: 3000 });
    assert(feedbackPosts.length === 1, `Expected 1 Hub feedback POST after retry, got ${feedbackPosts.length}`);
    validateFeedbackRequest(feedbackPosts[0], { expectScreenshot: false });
    await checkViewportIntegrity(page, 'Post-Hub-Feedback scroll reset');

    // Simulate transient HTTP 503: queues locally, shows pending dot, and auto-flushes on opening Feedback modal
    feedbackPosts = [];
    feedbackRouteMode = '503';
    allowExpectedFeedbackFaultConsole = true;
    await page.locator('[data-action="open-feedback"]').click();
    await page.locator('.vg-textarea').fill('QA transient 503 queued note');
    await page.locator('[data-action="submit-feedback"]').click();
    await page.locator('.vg-toast').waitFor({ state: 'visible', timeout: 3000 });
    allowExpectedFeedbackFaultConsole = false;
    assert(feedbackPosts.length === 0, 'HTTP 503 feedback should queue locally without succeeding');
    await page
      .locator('[data-action="open-feedback"] [data-role="feedback-pending-dot"]')
      .waitFor({ state: 'visible', timeout: 2000 });
    feedbackRouteMode = 'ok';
    await page.locator('[data-action="open-feedback"]').click();
    await page.waitForTimeout(350);
    assert(
      feedbackPosts.length === 1,
      `Expected queued 503 feedback to auto-flush when opening Feedback modal, got ${feedbackPosts.length}`,
    );
    validateFeedbackRequest(feedbackPosts[0], { expectScreenshot: false });
    await page.locator('[data-action="close-feedback"]').click();
    assert(
      (await page.locator('[data-action="open-feedback"] [data-role="feedback-pending-dot"]').count()) === 0,
      'Pending feedback dot must clear after Feedback-open flush',
    );

    // Simulate offline network disconnect: feedback queues locally, shows pending red dot, and auto-flushes on `online`
    assert(
      (await page.locator('[data-action="open-feedback"] [data-role="feedback-pending-dot"]').count()) === 0,
      'Hub Feedback button must not show pending dot when queue is empty',
    );
    feedbackPosts = [];
    feedbackRouteMode = 'abort';
    allowExpectedFeedbackFaultConsole = true;
    await page.locator('[data-action="open-feedback"]').click();
    await page.locator('.vg-textarea').fill('QA offline queued note');
    await page.locator('[data-action="submit-feedback"]').click();
    await page.locator('.vg-toast').waitFor({ state: 'visible', timeout: 3000 });
    allowExpectedFeedbackFaultConsole = false;
    assert(feedbackPosts.length === 0, 'Offline feedback should queue locally without hitting server');
    await page
      .locator('[data-action="open-feedback"] [data-role="feedback-pending-dot"]')
      .waitFor({ state: 'visible', timeout: 2000 });
    if (opts.screenshots) {
      await page.screenshot({ path: path.join(opts.outDir, 'hub-pending-feedback-portrait.png') });
    }
    feedbackRouteMode = 'ok';
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(350);
    assert(
      feedbackPosts.length === 1,
      `Expected queued offline feedback to auto-flush on online event, got ${feedbackPosts.length}`,
    );
    assert(
      (await page.locator('[data-action="open-feedback"] [data-role="feedback-pending-dot"]').count()) === 0,
      'Pending feedback dot must clear immediately after offline queue flushes',
    );
    validateFeedbackRequest(feedbackPosts[0], { expectScreenshot: false });

    // ------------------------------------------------------------------
    // 2. All 8 Mini-Games in 1P Portrait (390x844): Controls, Pause, Feedback
    // ------------------------------------------------------------------
    for (const gameId of ALL_GAMES) {
      await page.evaluate(() => window.__VIKING_TEST__?.setSeed(1337));
      await page.locator(`[data-game-id="${gameId}"]`).click();
      await page.locator('[data-screen="hint"]').waitFor({ state: 'visible', timeout: 2000 });
      await page.evaluate(() => window.__VIKING_TEST__?.skipHint());

      const snap1 = await page.evaluate(() => window.__VIKING_TEST__?.getState());
      assert(snap1?.screen === 'playing', `${gameId} failed to enter playing screen`);

      // Step a bit and exercise real pointer interaction
      await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(60));
      await checkViewportIntegrity(page, `${gameId} 1P portrait`);
      await checkHudControlGeometry(page, {
        expectPortrait2P: false,
        label: `${gameId} 1P portrait`,
      });

      const pad = page.locator('[data-seat-pad="0"]');
      const joy = page.locator('[data-seat-joystick="0"]');
      if (gameId === 'rune-run') {
        // Exercise both canvas swipes and dedicated lane buttons
        await page.mouse.move(195, 420);
        await page.mouse.down();
        await page.mouse.move(260, 420, { steps: 4 });
        await page.mouse.up();
        await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(12));
        await page.locator('[data-lane-action="left"]').click();
        await page.locator('[data-lane-action="jump"]').click();
        await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(18));
      } else if ((await pad.count()) > 0) {
        const box = await pad.boundingBox();
        if (box) {
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.down();
          await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(8));
          await page.mouse.up();
          await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(8));
        }
        // Verify tapping directly on the canvas (outside the drum pad) still animates the drum pad!
        if (gameId === 'longboat-drums') {
          await page.mouse.move(195, 280);
          await page.mouse.down();
          const pressedDuringCanvasTap = await pad.evaluate((el) =>
            el.classList.contains('is-pressed'),
          );
          assert(
            pressedDuringCanvasTap,
            'longboat-drums canvas tap outside drum must activate .is-pressed on the drum pad',
          );
          await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(6));
          // Observe transient 180ms .is-release-strike synchronously via MutationObserver to avoid IPC timing jitter
          await pad.evaluate((el) => {
            const win = window;
            win.__vgSawReleaseStrike = el.classList.contains('is-release-strike');
            const obs = new MutationObserver(() => {
              if (el.classList.contains('is-release-strike')) {
                win.__vgSawReleaseStrike = true;
              }
            });
            obs.observe(el, { attributes: true, attributeFilter: ['class'] });
            win.__vgReleaseStrikeObs = obs;
          });
          await page.mouse.up();
          const releaseDuringCanvasTap = await pad.evaluate((el) => {
            const win = window;
            const saw = Boolean(win.__vgSawReleaseStrike || el.classList.contains('is-release-strike'));
            win.__vgReleaseStrikeObs?.disconnect();
            delete win.__vgReleaseStrikeObs;
            delete win.__vgSawReleaseStrike;
            return saw;
          });
          assert(
            releaseDuringCanvasTap,
            'longboat-drums canvas release outside drum must trigger .is-release-strike on the drum pad',
          );
          await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(6));
          assert(
            loadedAudioWavs.size >= 14,
            `Expected all 14 CC0 acoustic drum & SFX WAV samples to load with HTTP 200, got ${loadedAudioWavs.size}`,
          );
        }
      } else if ((await joy.count()) > 0) {
        const box = await joy.boundingBox();
        if (box) {
          assert(
            box.width >= 98 && box.height >= 98,
            `1P Sea Serpent joystick expected >= 98px, got ${Math.round(box.width)}x${Math.round(box.height)}`,
          );
          const cx = box.x + box.width / 2;
          const cy = box.y + box.height / 2;
          await page.mouse.move(cx, cy);
          await page.mouse.down();
          await page.mouse.move(cx + 26, cy - 12, { steps: 4 });
          await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(12));
          await page.mouse.up();
        }
      } else if (gameId === 'puffin-pop') {
        // Direct-tap sweep across exact 3x3 portrait burrow centers, stepping 2 frames per row
        // so MAX_QUEUED_TAP_POINTS (4) never drops a tap even under CPU load
        const cols = [82, 195, 308];
        const rows = [326, 432, 538];
        for (const r of rows) {
          for (const c of cols) {
            await page.mouse.click(c, r);
          }
          await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(2));
        }
        await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(12));
      } else if (gameId === 'rune-echo') {
        // Step past Wave 1 Watch into Echo, then probe the 4 runestone quadrants until at least 1 note scores
        // so 1P Quick Play Solo Personal Best triggers cleanly on Podium & Hub!
        await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(45));
        const stoneCoords = [
          [110, 355],
          [280, 355],
          [110, 520],
          [280, 520],
        ];
        for (let attempt = 0; attempt < 4; attempt++) {
          const snapBefore = await page.evaluate(() => window.__VIKING_TEST__?.getState());
          if ((snapBefore?.scores?.[0] ?? 0) > 0) break;
          const [sx, sy] = stoneCoords[attempt];
          await page.mouse.click(sx, sy);
          await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(6));
          const snapAfter = await page.evaluate(() => window.__VIKING_TEST__?.getState());
          if ((snapAfter?.scores?.[0] ?? 0) > 0) break;
          // If that first tap missed, advance through celebrate + next Wave Watch into next Echo
          await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(150));
        }
        await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(6));
      } else {
        // drag-halves (Fjord Hockey): drag in bottom half
        await page.mouse.move(195, 650);
        await page.mouse.down();
        await page.mouse.move(250, 590, { steps: 4 });
        await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(12));
        await page.mouse.up();
      }

      if (opts.screenshots) {
        await page.screenshot({ path: path.join(opts.outDir, `game-${gameId}-1p-portrait.png`) });
        if (gameId === 'shield-bash') {
          // Advance cleanly until a bout ends so we visually verify the between-bout 3-win scoreboard!
          const sawBoutScore = await page.evaluate(() => {
            const testApi = window.__VIKING_TEST__;
            if (!testApi) return false;
            const before = (testApi.getState()?.scores ?? []).reduce((a, b) => a + b, 0);
            for (let i = 0; i < 60; i++) {
              testApi.stepFrames(15);
              const snap = testApi.getState();
              if (!snap || snap.screen !== 'playing') return false;
              const sum = (snap.scores ?? []).reduce((a, b) => a + b, 0);
              if (sum > before) {
                testApi.stepFrames(15);
                return true;
              }
            }
            return false;
          });
          if (sawBoutScore) {
            await page.screenshot({
              path: path.join(opts.outDir, 'game-shield-bash-bout-tally-portrait.png'),
            });
          }
        }
      }

      // Pause freeze check + Feedback from Pause returns to Pause
      await page.locator('[data-action="pause"]').click();
      await page.locator('[data-screen="paused"]').waitFor({ state: 'visible', timeout: 2000 });
      const tBefore = await page.evaluate(() => window.__VIKING_TEST__?.getState().timeLeftSec);
      await page.waitForTimeout(350);
      const tAfter = await page.evaluate(() => window.__VIKING_TEST__?.getState().timeLeftSec);
      assert(
        Math.abs(tBefore - tAfter) < 0.001,
        `${gameId} timer did not freeze while paused (${tBefore} -> ${tAfter})`,
      );

      if (gameId === 'longboat-drums') {
        if (opts.screenshots) {
          await page.screenshot({ path: path.join(opts.outDir, 'pause-portrait.png') });
        }
        feedbackPosts = [];
        await page.locator('[data-action="open-feedback"]').click();
        await page.locator('.vg-textarea').fill('QA verification note from Pause');
        await page.locator('[data-action="submit-feedback"]').click();
        await page.locator('.vg-toast').waitFor({ state: 'visible', timeout: 3000 });
        assert(feedbackPosts.length === 1, 'Expected 1 Pause feedback POST');
        validateFeedbackRequest(feedbackPosts[0], { expectScreenshot: true });
        const afterClose = await page.evaluate(() => window.__VIKING_TEST__?.getState());
        assert(
          afterClose?.screen === 'paused',
          `Closing Pause Feedback should return to paused, got ${afterClose?.screen}`,
        );
      } else {
        await page.locator('[data-action="open-feedback"]').click();
        await page.locator('[data-action="close-feedback"]').click();
        const afterClose = await page.evaluate(() => window.__VIKING_TEST__?.getState());
        assert(afterClose?.screen === 'paused', `${gameId} close Feedback must return to paused`);
      }

      await page.locator('[data-action="resume"]').click();
      assert(
        (await page.evaluate(() => window.__VIKING_TEST__?.getState().screen)) === 'playing',
        `${gameId} resume failed`,
      );

      if (
        gameId === 'sled-dash' ||
        gameId === 'rune-run' ||
        gameId === 'puffin-pop' ||
        gameId === 'rune-echo'
      ) {
        // Verify 1P Quick Play Solo finishes cleanly, records a versioned Personal Best,
        // displays the solo Podium + New Best badge, and surfaces ★ best badge on the 1P Hub card!
        const snapSolo = await page.evaluate(() => window.__VIKING_TEST__?.getState());
        assert(
          snapSolo?.scores?.length === 1,
          `1P Quick Play ${gameId} expected 1 solo seat, got ${snapSolo?.scores?.length}`,
        );
        await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(3200));
        await page.locator('[data-screen="podium"]').waitFor({ state: 'visible', timeout: 3000 });
        await page
          .locator('[data-role="solo-best-pill"].is-new-best')
          .waitFor({ state: 'visible', timeout: 2000 });
        await checkNoButtonOverlaps(
          page,
          '.vg-podium-modal .vg-modal-actions',
          'button',
          `${gameId} solo Podium actions`,
        );
        if (opts.screenshots) {
          await page.screenshot({
            path: path.join(opts.outDir, `podium-${gameId}-solo-portrait.png`),
          });
        }
        await page.locator('[data-action="home"]').click();
        await page.locator('[data-screen="hub"]').waitFor({ state: 'visible', timeout: 2000 });
        await page
          .locator(`[data-game-id="${gameId}"] [data-role="solo-best-badge"]`)
          .waitFor({ state: 'visible', timeout: 2000 });
        if (opts.screenshots && gameId === 'sled-dash') {
          await page.locator('[data-game-id="sled-dash"]').scrollIntoViewIfNeeded();
          await page.screenshot({
            path: path.join(opts.outDir, 'hub-with-solo-best-portrait.png'),
          });
        }
        // Personal best badge hides cleanly in 2P party mode
        await page.locator('[data-players="2"]').click();
        assert(
          (await page.locator('[data-role="solo-best-badge"]').count()) === 0,
          'Solo best badge must hide when 2P party mode is selected',
        );
        await page.locator('[data-players="1"]').click();
      } else {
        await page.locator('[data-action="pause"]').click();
        if (gameId === 'longboat-drums') {
          // Verify queued Pause feedback auto-flushes automatically when returning to Hub
          feedbackPosts = [];
          feedbackRouteMode = '503';
          allowExpectedFeedbackFaultConsole = true;
          await page.locator('[data-action="open-feedback"]').click();
          await page.locator('.vg-textarea').fill('QA pause queued note for Hub flush');
          await page.locator('[data-action="submit-feedback"]').click();
          await page.locator('.vg-toast').waitFor({ state: 'visible', timeout: 3000 });
          allowExpectedFeedbackFaultConsole = false;
          assert(feedbackPosts.length === 0, 'Queued 503 Pause feedback should stay queued before Hub return');
          await page
            .locator('[data-action="open-feedback"] [data-role="feedback-pending-dot"]')
            .waitFor({ state: 'visible', timeout: 2000 });
          feedbackRouteMode = 'ok';
        }
        await page.locator('[data-action="home"]').click();
        await page.locator('[data-screen="hub"]').waitFor({ state: 'visible', timeout: 2000 });
        if (gameId === 'longboat-drums') {
          await page.waitForTimeout(350);
          assert(
            feedbackPosts.length === 1,
            `Expected queued Pause feedback to auto-flush on Hub return, got ${feedbackPosts.length}`,
          );
          validateFeedbackRequest(feedbackPosts[0], { expectScreenshot: true });
          assert(
            (await page.locator('[data-action="open-feedback"] [data-role="feedback-pending-dot"]').count()) === 0,
            'Pending feedback dot must clear after Hub-return flush',
          );
        }
      }
    }

    // ------------------------------------------------------------------
    // 3. Full 3-Round Viking Cup Flow: Frenzy, Leader Crown, Cup Champion, Podium Feedback
    // ------------------------------------------------------------------
    await page.evaluate(() => window.__VIKING_TEST__?.setSeed(202701));
    await page.locator('[data-cup="3"]').click();
    for (let round = 1; round <= 3; round++) {
      await page.evaluate(() => window.__VIKING_TEST__?.skipHint());
      const cupState = await page.evaluate(() => window.__VIKING_TEST__?.getState());
      assert(
        cupState?.cup?.active && cupState.cup.currentRound === round,
        `Cup round mismatch: expected ${round}, got ${cupState?.cup?.currentRound}`,
      );
      if (round >= 2) {
        const seatedLeaders = (cupState.cup.leaders ?? []).filter(
          (idx) => idx < (cupState.scores?.length ?? 0),
        );
        const crownCount = await page.locator('.vg-leader-crown').count();
        assert(
          crownCount === seatedLeaders.length,
          `Cup Round ${round} expected ${seatedLeaders.length} leader crown(s) on seated Vikings, got ${crownCount}`,
        );
      }
      // Check geometry mid-round and inside final-10s Frenzy window (when still playing)
      await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(60));
      await checkHudControlGeometry(page, {
        expectPortrait2P: false,
        label: `Cup R${round} (${cupState?.activeGameId})`,
      });
      const toFrenzyFrames = await page.evaluate(() => {
        const s = window.__VIKING_TEST__?.getState();
        if (!s || s.screen !== 'playing' || s.timeLeftSec <= 10) return 0;
        return Math.max(0, Math.round((s.timeLeftSec - 7) * 60));
      });
      if (toFrenzyFrames > 0) {
        await page.evaluate((n) => window.__VIKING_TEST__?.stepFrames(n), toFrenzyFrames);
        const frenzySnap = await page.evaluate(() => window.__VIKING_TEST__?.getState());
        if (frenzySnap?.screen === 'playing') {
          await checkHudControlGeometry(page, {
            expectPortrait2P: false,
            label: `Cup R${round} Frenzy (${frenzySnap.activeGameId})`,
          });
        }
      }
      // Advance cleanly to Podium via deterministic simulation
      await page.evaluate(() => window.__VIKING_TEST__?.stepFrames(5400));
      await page.locator('[data-screen="podium"]').waitFor({ state: 'visible', timeout: 3000 });
      await checkNoButtonOverlaps(
        page,
        '.vg-podium-modal .vg-modal-actions',
        'button',
        `Podium R${round} actions`,
      );

      if (round < 3) {
        await page.locator('[data-action="next-round"]').click();
      } else {
        assert(
          (await page.locator('.vg-podium-modal.is-cup-final').count()) === 1,
          'Final Cup round missing is-cup-final ceremony styling',
        );
        if (opts.screenshots) {
          await page.screenshot({ path: path.join(opts.outDir, 'podium-cup-final-portrait.png') });
        }
        // Verify Podium Feedback API screenshot contract
        feedbackPosts = [];
        await page.locator('[data-action="open-feedback"]').click();
        await page.locator('.vg-textarea').fill('QA verification note from Podium');
        await page.locator('[data-action="submit-feedback"]').click();
        await page.locator('.vg-toast').waitFor({ state: 'visible', timeout: 3000 });
        assert(feedbackPosts.length === 1, 'Expected 1 Podium feedback POST');
        validateFeedbackRequest(feedbackPosts[0], { expectScreenshot: true });
        await page.locator('[data-action="home"]').click();
      }
    }

    // ------------------------------------------------------------------
    // 4. Optional 6-Frame Motion Filmstrips (in 1P Portrait)
    // ------------------------------------------------------------------
    for (const loc of opts.locales) {
      assert(ALL_LOCALES.includes(loc), `Unknown --locales value: ${loc}`);
    }
    for (const gameId of opts.filmstripGames) {
      assert(ALL_GAMES.includes(gameId), `Unknown --filmstrip game ID: ${gameId}`);
      await captureMotionFilmstrip(
        page,
        gameId,
        path.join(opts.outDir, `filmstrip-${gameId}.png`),
      );
    }

    await portraitCtx.close();

    // ------------------------------------------------------------------
    // 5. iPhone Pro Max Portrait (440x956): 2P Face-to-Face Controls Audit
    // ------------------------------------------------------------------
    const p2Ctx = await browser.newContext({
      viewport: { width: 440, height: 956 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const p2Page = await p2Ctx.newPage();
    attachGuards(p2Page);
    await p2Page.goto(`${baseUrl}?lang=nb`, { waitUntil: 'networkidle' });
    await p2Page.locator('[data-players="2"]').click();

    for (const gameId of ALL_GAMES.filter((id) => id !== 'rune-run')) {
      await p2Page.evaluate(() => window.__VIKING_TEST__?.setSeed(7777));
      await p2Page.locator(`[data-game-id="${gameId}"]`).click();
      await p2Page.evaluate(() => window.__VIKING_TEST__?.skipHint());
      await p2Page.evaluate(() => window.__VIKING_TEST__?.stepFrames(75));
      await checkViewportIntegrity(p2Page, `${gameId} 2P portrait 440x956`);
      await checkHudControlGeometry(p2Page, {
        expectPortrait2P:
          gameId !== 'fjord-hockey' && gameId !== 'puffin-pop' && gameId !== 'rune-echo',
        label: `${gameId} 2P portrait 440x956`,
      });
      if (opts.screenshots) {
        await p2Page.screenshot({
          path: path.join(opts.outDir, `game-${gameId}-2p-portrait.png`),
        });
      }
      await p2Page.locator('[data-action="pause"]').click();
      await p2Page.locator('[data-action="home"]').click();
    }

    // 4P portrait Sea Serpent ergonomic check on 440x894 (case clearance, larger pads, centered vertically)
    await p2Page.setViewportSize({ width: 440, height: 894 });
    await p2Page.locator('[data-players="4"]').click();
    await p2Page.evaluate(() => window.__VIKING_TEST__?.setSeed(7788));
    await p2Page.locator('[data-game-id="sea-serpent"]').click();
    await p2Page.evaluate(() => window.__VIKING_TEST__?.skipHint());
    await p2Page.evaluate(() => window.__VIKING_TEST__?.stepFrames(75));
    await checkViewportIntegrity(p2Page, 'sea-serpent 4P portrait 440x894');
    await checkHudControlGeometry(p2Page, {
      expectPortrait2P: false,
      label: 'sea-serpent 4P portrait 440x894',
    });
    const joy4pStats = await p2Page.evaluate(() => {
      const pads = Array.from(document.querySelectorAll('.vg-joy-pad')).map((el) =>
        el.getBoundingClientRect(),
      );
      return pads.map((r) => ({
        w: Math.round(r.width),
        h: Math.round(r.height),
        left: Math.round(r.left),
        rightGap: Math.round(window.innerWidth - r.right),
      }));
    });
    assert(joy4pStats.length === 4, `Expected 4 joysticks in 4P Sea Serpent, got ${joy4pStats.length}`);
    for (const s of joy4pStats) {
      assert(s.w >= 82 && s.h >= 82, `4P portrait joystick expected >= 82px, got ${s.w}x${s.h}`);
      assert(
        Math.min(s.left, s.rightGap) >= 24,
        `4P portrait joystick too close to phone case edge (left=${s.left}, rightGap=${s.rightGap})`,
      );
    }
    if (opts.screenshots) {
      await p2Page.screenshot({
        path: path.join(opts.outDir, 'game-sea-serpent-4p-portrait.png'),
      });
    }
    await p2Page.locator('[data-action="pause"]').click();
    await p2Page.locator('[data-action="home"]').click();
    await p2Ctx.close();

    // ------------------------------------------------------------------
    // 6. Phone Landscape Rotate Prompt (844x390 coarse touch)
    // ------------------------------------------------------------------
    const phoneLandCtx = await browser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const phoneLandPage = await phoneLandCtx.newPage();
    attachGuards(phoneLandPage);
    await phoneLandPage.goto(`${baseUrl}?lang=de`, { waitUntil: 'networkidle' });
    const rotateVisible = await phoneLandPage.evaluate(() => {
      const el = document.querySelector('[data-role="rotate-prompt"]');
      return el ? window.getComputedStyle(el).display !== 'none' : false;
    });
    assert(rotateVisible, 'Phone landscape (844x390 touch) must display rotate-to-portrait prompt');
    await phoneLandPage.locator('[data-action="dismiss-rotate"]').click();
    const rotateAfterDismiss = await phoneLandPage.evaluate(() => {
      const el = document.querySelector('[data-role="rotate-prompt"]');
      return el ? window.getComputedStyle(el).display !== 'none' : false;
    });
    assert(!rotateAfterDismiss, 'Rotate prompt failed to dismiss');
    await phoneLandCtx.close();

    // ------------------------------------------------------------------
    // 7. iPad Landscape (1024x768): No rotate prompt, 4P Layout & German Strings
    // ------------------------------------------------------------------
    const ipadCtx = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
      isMobile: false,
      deviceScaleFactor: 2,
    });
    const ipadPage = await ipadCtx.newPage();
    attachGuards(ipadPage);
    await ipadPage.goto(`${baseUrl}?lang=de`, { waitUntil: 'networkidle' });
    const ipadRotate = await ipadPage.evaluate(() => {
      const el = document.querySelector('[data-role="rotate-prompt"]');
      return el ? window.getComputedStyle(el).display !== 'none' : false;
    });
    assert(!ipadRotate, 'iPad landscape (1024x768) must NOT show phone rotate prompt');
    await checkViewportIntegrity(ipadPage, 'Hub iPad landscape de');
    await checkNoButtonOverlaps(ipadPage, '.vg-game-grid', '.vg-game-card', 'Hub iPad grid de');
    if (opts.screenshots) {
      await ipadPage.screenshot({ path: path.join(opts.outDir, 'hub-landscape-de.png') });
    }

    // 1P iPad landscape check on dedicated 1P Rune Run, Puffin Pop & Rune Echo
    for (const soloLandGame of ['rune-run', 'puffin-pop', 'rune-echo']) {
      await ipadPage.evaluate(() => window.__VIKING_TEST__?.setSeed(8877));
      await ipadPage.locator(`[data-game-id="${soloLandGame}"]`).click();
      await ipadPage.evaluate(() => window.__VIKING_TEST__?.skipHint());
      await ipadPage.evaluate(() => window.__VIKING_TEST__?.stepFrames(60));
      await checkViewportIntegrity(ipadPage, `${soloLandGame} 1P iPad landscape`);
      await checkHudControlGeometry(ipadPage, {
        expectPortrait2P: false,
        label: `${soloLandGame} 1P iPad landscape`,
      });
      if (opts.screenshots) {
        await ipadPage.screenshot({
          path: path.join(opts.outDir, `game-${soloLandGame}-1p-landscape.png`),
        });
      }
      await ipadPage.locator('[data-action="pause"]').click();
      await ipadPage.locator('[data-action="home"]').click();
    }

    // 2P iPad landscape check on Puffin Pop & Rune Echo mirrored duels
    await ipadPage.locator('[data-players="2"]').click();
    for (const duelLandGame of ['puffin-pop', 'rune-echo']) {
      await ipadPage.evaluate(() => window.__VIKING_TEST__?.setSeed(8880));
      await ipadPage.locator(`[data-game-id="${duelLandGame}"]`).click();
      await ipadPage.evaluate(() => window.__VIKING_TEST__?.skipHint());
      await ipadPage.evaluate(() => window.__VIKING_TEST__?.stepFrames(75));
      await checkViewportIntegrity(ipadPage, `${duelLandGame} 2P iPad landscape`);
      await checkHudControlGeometry(ipadPage, {
        expectPortrait2P: false,
        label: `${duelLandGame} 2P iPad landscape`,
      });
      if (opts.screenshots) {
        await ipadPage.screenshot({
          path: path.join(opts.outDir, `game-${duelLandGame}-2p-landscape.png`),
        });
      }
      await ipadPage.locator('[data-action="pause"]').click();
      await ipadPage.locator('[data-action="home"]').click();
    }

    // 4P iPad check on Sea Serpent, Longboat Drums & Sled Dash
    await ipadPage.locator('[data-players="4"]').click();
    for (const gameId of ['sea-serpent', 'longboat-drums', 'sled-dash']) {
      await ipadPage.evaluate(() => window.__VIKING_TEST__?.setSeed(8888));
      await ipadPage.locator(`[data-game-id="${gameId}"]`).click();
      await ipadPage.evaluate(() => window.__VIKING_TEST__?.skipHint());
      await ipadPage.evaluate(() => window.__VIKING_TEST__?.stepFrames(60));
      await checkViewportIntegrity(ipadPage, `${gameId} 4P iPad landscape`);
      await checkHudControlGeometry(ipadPage, {
        expectPortrait2P: false,
        label: `${gameId} 4P iPad landscape`,
      });
      if (opts.screenshots) {
        await ipadPage.screenshot({
          path: path.join(opts.outDir, `game-${gameId}-4p-landscape.png`),
        });
      }
      await ipadPage.locator('[data-action="pause"]').click();
      await ipadPage.locator('[data-action="home"]').click();
    }
    await ipadCtx.close();

    assert(consoleErrors.length === 0, `Console errors:\n  ${consoleErrors.join('\n  ')}`);
    assert(pageErrors.length === 0, `Page errors:\n  ${pageErrors.join('\n  ')}`);
    assert(failedRequests.length === 0, `Failed HTTP requests:\n  ${failedRequests.join('\n  ')}`);

    console.log(
      `PASS: Viking Games QA verified (${ALL_GAMES.length} games, ${opts.locales.join('/')}, 1P/2P/4P portrait+landscape, 3-round Cup, Feedback API contract).`,
    );
    if (opts.screenshots || opts.filmstripGames.length > 0) {
      console.log(`Artifacts written to: ${opts.outDir}`);
    }
  } finally {
    try {
      if (browser) {
        await browser.close();
      }
    } finally {
      server.closeAllConnections?.();
      server.close();
    }
  }
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
