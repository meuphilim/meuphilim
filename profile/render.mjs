import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');
const dataPath = path.join(__dirname, 'data', 'github.json');
const cardsDir = path.join(__dirname, 'cards');

const config = JSON.parse(await readFile(configPath, 'utf8'));

// Load local JetBrains Mono fonts from @fontsource/jetbrains-mono
const font400Buf = await readFile(
  path.join(rootDir, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2')
);
const font700Buf = await readFile(
  path.join(rootDir, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2')
);

const fontCache = new Map();
async function embedFontCss(text, weights = [400, 700]) {
  const uniqueChars = [...new Set((text + ' ').split(''))].sort().join('');
  const rules = [];
  for (const w of weights) {
    const cacheKey = `${w}:${uniqueChars}`;
    let b64 = fontCache.get(cacheKey);
    if (!b64) {
      const buf = w >= 600 ? font700Buf : font400Buf;
      const subset = await subsetFont(buf, uniqueChars, { targetFormat: 'woff2' });
      b64 = Buffer.from(subset).toString('base64');
      fontCache.set(cacheKey, b64);
    }
    rules.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:${w};src:url(data:font/woff2;base64,${b64}) format('woff2');}`
    );
  }
  return rules.join('');
}

// Utilities
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncate(str, maxChars) {
  const s = String(str ?? '');
  if (s.length <= maxChars) return s;
  return s.slice(0, Math.max(1, maxChars - 1)).trimEnd() + '…';
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function shortHash(text) {
  return createHash('sha1').update(text).digest('hex').slice(0, 7);
}

function wrapText(text, maxChars) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    if (!line) {
      line = w;
    } else if ((line + ' ' + w).length <= maxChars) {
      line += ' ' + w;
    } else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines.map((ln) => truncate(ln, maxChars));
}

// Mathematically exact rounded-rect subpath using stroke-linejoin="round" (cuts SVG size by ~70%!)
function rrSubpath(x, y, w, h, r) {
  const rx = Math.min(r, w / 2, h / 2);
  const X = Number((x + rx).toFixed(1));
  const Y = Number((y + rx).toFixed(1));
  const hm = Number((w - 2 * rx).toFixed(1));
  const vm = Number((h - 2 * rx).toFixed(1));
  return `M${X} ${Y}h${hm}v${vm}h-${hm}z`;
}

function batchRoundedRects(items) {
  // items: [{ x, y, w, h, r, fill, cls, extra }]
  const groups = new Map();
  for (const it of items) {
    const sw = Number((2 * Math.min(it.r, it.w / 2, it.h / 2)).toFixed(1));
    const key = `${it.cls || ''}|${it.fill}|${sw}|${it.extra || ''}`;
    let arr = groups.get(key);
    if (!arr) {
      arr = [];
      groups.set(key, arr);
    }
    arr.push(rrSubpath(it.x, it.y, it.w, it.h, it.r));
  }
  const out = [];
  for (const [key, subpaths] of groups.entries()) {
    const [cls, fill, sw, extra] = key.split('|');
    const clsAttr = cls ? ` class="${cls}"` : '';
    const extraAttr = extra ? ` ${extra}` : '';
    out.push(
      `<path${clsAttr} fill="${fill}" stroke="${fill}" stroke-width="${sw}" stroke-linejoin="round"${extraAttr} d="${subpaths.join('')}"/>`
    );
  }
  return out.join('\n');
}

// 5x7 Pixel font for header name
const PIXEL_FONT = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  ' ': ['00', '00', '00', '00', '00', '00', '00'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00', '00', '00', '00', '00', '11', '11'],
};

// Icon helper: uses simple-icons, or clean line SVG fallback
function renderIconSvg(iconKey, size, color) {
  if (iconKey === 'linkedin') {
    return `<g transform="scale(${(size / 24).toFixed(4)})" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="4"/>
      <line x1="8" y1="10.5" x2="8" y2="16.5"/>
      <circle cx="8" cy="7.5" r="0.6" fill="${color}"/>
      <path d="M12 16.5v-6m0 2c0-1.6 1.2-2.5 2.5-2.5s2.5.9 2.5 2.5v4"/>
    </g>`;
  }
  const si = simpleIcons[iconKey];
  if (si && si.path) {
    return `<g transform="scale(${(size / 24).toFixed(4)})"><path fill="${color}" d="${si.path}"/></g>`;
  }
  return `<g transform="scale(${(size / 24).toFixed(4)})" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
    <rect x="4" y="4" width="6" height="6" rx="1"/>
    <rect x="14" y="4" width="6" height="6" rx="1"/>
    <rect x="4" y="14" width="6" height="6" rx="1"/>
    <rect x="14" y="14" width="6" height="6" rx="1"/>
  </g>`;
}

// Build deterministic sample data when github.json doesn't exist yet
function buildSampleData() {
  const rand = seededRand(20261220);
  const today = new Date('2026-12-20T12:00:00Z');
  const weeks = [];
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 52 * 7 - start.getUTCDay());

  let total = 0;
  const allDays = [];
  for (let w = 0; w < 53; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const dt = new Date(start);
      dt.setUTCDate(start.getUTCDate() + w * 7 + d);
      if (dt > today) break;
      const iso = dt.toISOString().slice(0, 10);
      const wave = 0.5 + 0.5 * Math.sin(w * 0.35);
      let count = 0;
      if (w >= 34 && w <= 36) {
        count = 2 + Math.floor(rand() * 7);
      } else if (w >= 50 && w <= 52 && d <= today.getUTCDay()) {
        count = 1 + Math.floor(rand() * 5);
      } else if (rand() < 0.42 + wave * 0.25) {
        count = 1 + Math.floor(rand() * 6);
      }
      total += count;
      const item = { date: iso, contributionCount: count, weekday: d };
      days.push(item);
      allDays.push(item);
    }
    weeks.push({ contributionDays: days });
  }

  let longest = { count: 0, start: null, end: null };
  let run = 0;
  let runStart = null;
  for (const d of allDays) {
    if (d.contributionCount > 0) {
      if (run === 0) runStart = d.date;
      run++;
      if (run > longest.count) longest = { count: run, start: runStart, end: d.date };
    } else {
      run = 0;
      runStart = null;
    }
  }
  let current = { count: 0, start: null, end: null };
  for (let i = allDays.length - 1; i >= 0; i--) {
    if (allDays[i].contributionCount > 0) {
      current.count++;
      if (!current.end) current.end = allDays[i].date;
      current.start = allDays[i].date;
    } else break;
  }

  return {
    isSample: true,
    fetchedAt: null,
    username: config.username,
    followers: 0,
    repos: 24,
    stars: 0,
    commits: 412,
    prs: 28,
    issues: 14,
    totalContributions: total,
    streaks: { current, longest },
    languages: [
      { name: 'TypeScript', size: 460000, color: '#3178C6' },
      { name: 'JavaScript', size: 280000, color: '#F1E05A' },
      { name: 'CSS', size: 120000, color: '#663399' },
      { name: 'HTML', size: 80000, color: '#E34C26' },
      { name: 'Python', size: 40000, color: '#3572A5' },
      { name: 'SCSS', size: 20000, color: '#C6538C' },
    ],
    repoMap: {},
    weeks,
  };
}

let ghData;
if (existsSync(dataPath)) {
  const parsed = JSON.parse(await readFile(dataPath, 'utf8'));
  ghData = { ...parsed, isSample: false };
  console.log(`[profile/render] Using live data from ${dataPath}`);
} else {
  ghData = buildSampleData();
  console.log('[profile/render] No profile/data/github.json found — using sample data with badges.');
}

// Bayer 4x4 ordered dithering matrix (-0.5 .. +0.5)
const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
].map((row) => row.map((v) => v / 16 - 0.5));

// Smart RGB 40x40 portrait loader:
// - Optional config.photoCrop framing
// - Border 75th-percentile background detection (robust against dark corner objects like the top-right cat!)
// - S-curve contrast + Bayer 4x4 ordered dithering for crisp silhouettes
// - Warm chroma eye detection ('eye' marker) so glowing yellow cat eyes light up in neon orange!
async function loadPortraitGrid() {
  const photoPath = path.resolve(rootDir, config.photo);
  const size = 40;
  let img = sharp(photoPath);
  const meta = await img.metadata();
  if (config.photoCrop && meta.width && meta.height) {
    const left = Math.max(0, Math.round(meta.width * (config.photoCrop.leftPct ?? 0)));
    const top = Math.max(0, Math.round(meta.height * (config.photoCrop.topPct ?? 0)));
    const side = Math.min(
      meta.width - left,
      meta.height - top,
      Math.round(Math.min(meta.width, meta.height) * (config.photoCrop.sizePct ?? 1))
    );
    if (side > 10) {
      img = img.extract({ left, top, width: side, height: side });
    }
  }

  const { data, info } = await img
    .resize(size, size, { fit: 'cover', position: 'attention' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const ch = info.channels; // 3 (RGB)
  const lums = new Float32Array(size * size);
  const warmEyes = new Uint8Array(size * size);
  const borderSamples = [];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * ch;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lums[y * size + x] = lum;

      // Detect glowing yellow/amber accents (cat eyes!) surrounded by darker fur
      if (r > 130 && g > 105 && r - b > 48 && g - b > 32) {
        warmEyes[y * size + x] = 1;
      }

      if (x === 0 || y === 0 || x === size - 1 || y === size - 1) {
        borderSamples.push(lum);
      }
    }
  }

  borderSamples.sort((a, b) => a - b);
  // 75th percentile of border pixels accurately captures the plain light backdrop even when a dark figure touches one edge
  const bgRef = borderSamples[Math.floor(borderSamples.length * 0.75)] ?? 230;

  // Normalize foreground dynamic range (5th to 95th percentile)
  const sortedAll = [...lums].sort((a, b) => a - b);
  const lo = sortedAll[Math.floor(sortedAll.length * 0.04)] ?? 15;
  const hi = Math.max(lo + 1, sortedAll[Math.floor(sortedAll.length * 0.94)] ?? 245);

  const grid = [];
  for (let y = 0; y < size; y++) {
    const row = [];
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const lum = lums[i];
      if (warmEyes[i]) {
        row.push('eye');
        continue;
      }
      const distFromCenter = Math.hypot((x - (size - 1) / 2) / (size / 2), (y - (size - 1) / 2) / (size / 2));
      // Plain background pixels become empty squares (0)
      if (Math.abs(lum - bgRef) < 22 && distFromCenter > 0.42) {
        row.push(0);
        continue;
      }
      // S-curve contrast + subtle Bayer ordered dithering
      let norm = Math.min(1, Math.max(0, (lum - lo) / (hi - lo)));
      norm = norm * norm * (3 - 2 * norm); // smoothstep S-curve
      const dither = BAYER_4X4[y & 3][x & 3] * 0.16;
      const darkness = Math.min(1, Math.max(0, 1 - norm + dither));
      const bucket = Math.min(6, Math.max(1, Math.round(darkness * 5) + 1));
      row.push(bucket);
    }
    grid.push(row);
  }
  return grid;
}

const portraitGrid = await loadPortraitGrid();

// Shared SVG wrapper (includes subtle neon glow filter in dark mode)
async function svgShell({ width, height, title, desc, textForFont, mode, theme, extraCss, body, weights = [400, 700] }) {
  const fontCss = await embedFontCss(textForFont, weights);
  const r = 14;
  const defs =
    mode === 'dark'
      ? `<defs>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="2.2" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>`
      : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <desc>${esc(desc || title)}</desc>
  ${defs}
  <style>
    ${fontCss}
    svg { font-family: 'JetBrains Mono', monospace; }
    text { font-family: 'JetBrains Mono', monospace; }
    @media (prefers-reduced-motion: reduce) {
      * { animation: none !important; }
    }
    ${extraCss}
  </style>
  <rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="${r}" fill="${theme.card}" stroke="${theme.border}" stroke-width="1.5"/>
  ${body}
</svg>\n`;
}

function sampleBadge(x, y, theme) {
  return `<g transform="translate(${x}, ${y})">
    <rect x="0" y="0" width="96" height="22" rx="5" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
    <circle cx="11" cy="11" r="3" fill="${theme.accent}"/>
    <text x="20" y="15" font-size="10.5" font-weight="700" fill="${theme.muted}">Sample data</text>
  </g>`;
}

function cardHeader(x, y, label, theme, accentColor) {
  return `<g transform="translate(${x}, ${y})">
    <rect x="0" y="2" width="10" height="10" rx="2" fill="${accentColor}"/>
    <text x="18" y="12" font-size="13" font-weight="700" letter-spacing="0.06em" fill="${theme.muted}">${esc(label)}</text>
  </g>`;
}

// 1. HEADER CARD (1280 x 420) — compressed with batched <path> layers + neon glow + telemetry
async function renderHeader(mode, theme) {
  const W = 1280;
  const H = 420;
  const name = (config.fullName || config.shortName || 'PHILIM').toUpperCase();
  const role = truncate(config.role, 54);
  const company = truncate(config.company || '', 40);
  const locationLine = `${config.location}${config.timezone ? ` · ${config.timezone}` : ''}`;
  const tag = `@${config.username} · since ${config.since || '2013'}`;
  const glowAttr = mode === 'dark' ? 'filter="url(#glow)"' : '';

  // Left: 40x40 portrait rounded squares batched into <path>s
  const cell = 7;
  const gap = 1.5;
  const step = cell + gap;
  const pX = 48;
  const pY = 40;
  const pSize = 40 * step - gap;

  const portraitItems = [];
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const rawIdx = portraitGrid[y][x];
      let shade;
      let extra = '';
      if (rawIdx === 0) {
        shade = theme.portrait[0];
      } else if (rawIdx === 'eye') {
        shade = theme.accent;
        extra = glowAttr;
      } else {
        // Flip shades between light and dark mode so silhouette & features always read clearly
        const mapped = mode === 'dark' ? 7 - rawIdx : rawIdx;
        shade = theme.portrait[Math.min(6, Math.max(1, mapped))];
      }
      const d = (x + y) / 78;
      const cls = rawIdx === 0 ? 'pb' : `p${Math.min(8, Math.floor(d * 9))}`;
      portraitItems.push({
        x: pX + x * step,
        y: pY + y * step,
        w: cell,
        h: cell,
        r: 2,
        fill: shade,
        cls,
        extra,
      });
    }
  }

  // Right: pixel-font name grid batched into <path>s
  const rightX = pX + pSize + 64;
  const rightW = W - rightX - 48;

  let cursorCol = 0;
  const charMeta = [];
  for (let i = 0; i < name.length; i++) {
    const glyph = PIXEL_FONT[name[i]] || PIXEL_FONT[' '];
    const w = glyph[0].length;
    charMeta.push({ ch: name[i], glyph, start: cursorCol, width: w, idx: i });
    cursorCol += w + (i < name.length - 1 ? 1 : 0);
  }
  const nameCols = cursorCol;

  const gCell = 9.1;
  const gGap = 2;
  const gStep = gCell + gGap;
  const maxCols = Math.floor((rightW + gGap) / gStep);
  const hasCursor = maxCols >= nameCols + 5;
  const actualCols = hasCursor ? Math.min(maxCols, nameCols + 5) : Math.min(maxCols, nameCols + 2);
  const gridRows = 15;
  const startCol = hasCursor ? 1 : Math.max(0, Math.floor((actualCols - nameCols) / 2));
  const startRow = 4;

  const accentStartIdx = name.endsWith('IM') ? name.length - 2 : Math.ceil(name.length * 0.65);
  const litMap = new Map();
  for (const cm of charMeta) {
    const isAccent = cm.idx >= accentStartIdx;
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < cm.width; c++) {
        if (cm.glyph[r][c] === '1') {
          litMap.set(`${startCol + cm.start + c},${startRow + r}`, isAccent);
        }
      }
    }
  }

  const cursorSet = new Set();
  if (hasCursor) {
    const cursorStartCol = startCol + nameCols + 1;
    for (let r = 0; r < 7; r++) {
      cursorSet.add(`${cursorStartCol},${startRow + r}`);
      cursorSet.add(`${cursorStartCol + 1},${startRow + r}`);
    }
  }

  const haloSet = new Set();
  for (const key of [...litMap.keys(), ...cursorSet]) {
    const [kc, kr] = key.split(',').map(Number);
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nk = `${kc + dc},${kr + dr}`;
        if (!litMap.has(nk) && !cursorSet.has(nk)) {
          haloSet.add(nk);
        }
      }
    }
  }

  const rand = seededRand(4213);
  const gridItems = [];
  const gridW = actualCols * gStep - gGap;
  const gX = Number((rightX + (rightW - gridW) / 2).toFixed(1));
  const gY = 86;
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < actualCols; c++) {
      const key = `${c},${r}`;
      const px = gX + c * gStep;
      const py = gY + r * gStep;
      if (litMap.has(key)) {
        const colNorm = Math.min(9, Math.floor((c / actualCols) * 10));
        const color = litMap.get(key) ? theme.accent : theme.accentAlt;
        gridItems.push({
          x: px,
          y: py,
          w: gCell,
          h: gCell,
          r: 2.2,
          fill: color,
          cls: `n${colNorm}`,
          extra: glowAttr,
        });
      } else if (cursorSet.has(key)) {
        gridItems.push({
          x: px,
          y: py,
          w: gCell,
          h: gCell,
          r: 2.2,
          fill: theme.accent,
          cls: 'nc',
          extra: glowAttr,
        });
      } else if (haloSet.has(key)) {
        gridItems.push({
          x: px,
          y: py,
          w: gCell,
          h: gCell,
          r: 2.2,
          fill: theme.squares[0],
          cls: 'bgh',
        });
      } else {
        const rv = rand();
        const bgColor = rv < 0.72 ? theme.squares[0] : rv < 0.9 ? theme.squares[1] : theme.squares[2];
        const cls = rv < 0.72 ? 'bg0' : 'bg1';
        gridItems.push({ x: px, y: py, w: gCell, h: gCell, r: 2.2, fill: bgColor, cls });
      }
    }
  }

  const portraitAnimRules = [];
  for (let i = 0; i < 9; i++) {
    const start = (i * 5).toFixed(1);
    const end = Math.min(100, i * 5 + 45).toFixed(1);
    portraitAnimRules.push(
      `.p${i}{animation:pPop_${i} 1.6s ease-out 1 forwards;}
      @keyframes pPop_${i}{0%{opacity:0.12;} ${start}%{opacity:0.12;} ${end}%{opacity:1;} 100%{opacity:1;}}`
    );
  }

  const nameAnimRules = [];
  for (let i = 0; i < 10; i++) {
    const s = (i * 5).toFixed(1);
    const e = Math.min(100, i * 5 + 40).toFixed(1);
    const sw1 = (80 + i * 1.1).toFixed(1);
    const sw2 = (83 + i * 1.1).toFixed(1);
    const sw3 = (87 + i * 1.1).toFixed(1);
    nameAnimRules.push(
      `.n${i}{animation:nIn_${i} 1.6s ease-out 1 forwards, nSweep_${i} 14s ease-in-out 2s infinite;}
      @keyframes nIn_${i}{0%{opacity:0.15;} ${s}%{opacity:0.15;} ${e}%{opacity:1;} 100%{opacity:1;}}
      @keyframes nSweep_${i}{0%,${sw1}%{opacity:1;filter:brightness(1);} ${sw2}%{opacity:1;filter:brightness(1.45);} ${sw3}%,100%{opacity:1;filter:brightness(1);}}`
    );
  }

  const extraCss = `
    .pb{opacity:0.75;}
    .bgh{opacity:0.28;}
    .bg0{opacity:0.65;}
    .bg1{opacity:0.42;}
    .nc{animation:curBlink 1.15s steps(2, start) 1.6s infinite;}
    @keyframes curBlink{0%,49%{opacity:1;} 50%,100%{opacity:0.18;}}
    .hdr-text{animation:hFade 1.5s ease-out 1 forwards;}
    @keyframes hFade{0%{opacity:0.2;} 100%{opacity:1;}}
    ${portraitAnimRules.join('\n')}
    ${nameAnimRules.join('\n')}
  `;

  const infoY = 328;
  const companyBadge = company
    ? `<g transform="translate(${W - 48}, 40)">
        <text x="0" y="10" text-anchor="end" font-size="12.5" font-weight="700" fill="${theme.muted}">⚡ ${esc(company)}</text>
      </g>`
    : '';

  const textAll = `${tag}${company}${role}${locationLine}${name}⚡📍`;

  const body = `
    <g>
      <rect x="${pX - 10}" y="${pY - 10}" width="${pSize + 20}" height="${pSize + 20}" rx="12" fill="${theme.card}" stroke="${theme.border}" stroke-width="1.5"/>
      ${batchRoundedRects(portraitItems)}
    </g>
    <g transform="translate(${rightX}, 40)">
      <rect x="0" y="0" width="10" height="10" rx="2" fill="${theme.accentAlt}"/>
      <rect x="14" y="0" width="10" height="10" rx="2" fill="${theme.accent}"/>
      <text x="34" y="10" font-size="13" font-weight="700" fill="${theme.muted}">${esc(tag)}</text>
    </g>
    ${companyBadge}
    <g>${batchRoundedRects(gridItems)}</g>
    <g class="hdr-text">
      <text x="${rightX}" y="${infoY}" font-size="21.5" font-weight="700" fill="${theme.text}">${esc(role)}</text>
      <rect x="${rightX}" y="${infoY + 13}" width="64" height="4" rx="2" fill="${theme.accentAlt}"/>
      <rect x="${rightX + 70}" y="${infoY + 13}" width="32" height="4" rx="2" fill="${theme.accent}"/>
      <text x="${rightX}" y="${infoY + 44}" font-size="15" font-weight="400" fill="${theme.muted}">📍 ${esc(locationLine)}</text>
    </g>
  `;

  return svgShell({
    width: W,
    height: H,
    title: `${name} — ${role}`,
    desc: `${name}, ${role}, ${locationLine}`,
    textForFont: textAll,
    mode,
    theme,
    extraCss,
    body,
  });
}

// 2. ABOUT CARD (1280 x 284) — git log --graph
async function renderAbout(mode, theme) {
  const W = 1280;
  const H = 284;
  const commits = config.about;
  const lineX = 58;
  const startY = 86;
  const rowH = 48;
  const glowAttr = mode === 'dark' ? ' filter="url(#glow)"' : '';

  const textParts = [
    'git log --graph --oneline',
    '(HEAD -> main)',
    ...commits.map((c) => truncate(c.message, 68) + c.date + shortHash(c.message)),
  ];

  const rows = commits
    .map((c, i) => {
      const y = startY + i * rowH;
      const hash = shortHash(c.message);
      const isHead = i === 0;
      const dotColor = isHead ? theme.accent : theme.accentAlt;
      const msg = truncate(c.message, isHead ? 54 : 68);
      const headTag = isHead
        ? `<text class="head-glow" x="190" y="${y + 5}" font-size="13.5" font-weight="700" fill="${theme.accent}">(HEAD -&gt; main)</text>`
        : '';
      const msgX = isHead ? 330 : 190;
      return `<g class="c${i}">
        <rect${isHead ? ' class="head-glow"' : ''} x="${lineX - 7}" y="${y - 7}" width="14" height="14" rx="3" fill="${dotColor}" stroke="${theme.card}" stroke-width="2"${isHead ? glowAttr : ''}/>
        <text x="96" y="${y + 5}" font-size="14" font-weight="700" fill="${isHead ? theme.accent : theme.accentAlt}">${hash}</text>
        ${headTag}
        <text x="${msgX}" y="${y + 5}" font-size="15.5" font-weight="400" fill="${theme.text}">${esc(msg)}</text>
        <text x="${W - 44}" y="${y + 5}" text-anchor="end" font-size="13.5" font-weight="400" fill="${theme.muted}">${esc(c.date)}</text>
      </g>`;
    })
    .join('');

  const railLen = (commits.length - 1) * rowH;
  const animRules = commits
    .map((_, i) => {
      const s = (i * 15).toFixed(1);
      const e = Math.min(100, i * 15 + 45).toFixed(1);
      return `.c${i}{animation:cIn_${i} 1.6s ease-out 1 forwards;}
      @keyframes cIn_${i}{0%{opacity:0;transform:translateX(-10px);} ${s}%{opacity:0;transform:translateX(-10px);} ${e}%{opacity:1;transform:translateX(0);} 100%{opacity:1;transform:translateX(0);}}`;
    })
    .join('\n');

  const extraCss = `
    .rail{stroke-dasharray:${railLen};stroke-dashoffset:${railLen};animation:railDraw 1.5s ease-out 1 forwards;}
    @keyframes railDraw{0%{stroke-dashoffset:${railLen};} 100%{stroke-dashoffset:0;}}
    .head-glow{animation:headBreath 5.3s ease-in-out 1.8s infinite;}
    @keyframes headBreath{0%,100%{opacity:1;filter:brightness(1);} 50%{opacity:0.78;filter:brightness(1.3);}}
    ${animRules}
  `;

  const body = `
    ${cardHeader(40, 32, 'git log --graph --oneline', theme, theme.accentAlt)}
    <line class="rail" x1="${lineX}" y1="${startY}" x2="${lineX}" y2="${startY + railLen}" stroke="${theme.border}" stroke-width="3" stroke-linecap="round"/>
    ${rows}
  `;

  return svgShell({
    width: W,
    height: H,
    title: 'About — git log',
    desc: commits.map((c) => `${c.date}: ${c.message}`).join(' | '),
    textForFont: textParts.join(''),
    mode,
    theme,
    extraCss,
    body,
  });
}

// 3. STACK CARD (1280 x 308) — 8 tiles per row x 2 rows
async function renderStack(mode, theme) {
  const W = 1280;
  const H = 308;
  const items = config.stack.slice(0, 16);
  const cols = 8;
  const padX = 40;
  const startY = 74;
  const tileGap = 14;
  const tileW = Math.floor((W - padX * 2 - tileGap * (cols - 1)) / cols);
  const tileH = 96;

  const tiles = items
    .map((item, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = padX + col * (tileW + tileGap);
      const y = startY + row * (tileH + tileGap);
      const isAlt = (col + row) % 2 === 0;
      const iconColor = isAlt ? theme.accentAlt : theme.accent;
      const iconG = renderIconSvg(item.icon, 32, iconColor);
      const label = truncate(item.name, 14);
      return `<g transform="translate(${x}, ${y})">
        <g class="t${i}">
          <rect x="0" y="0" width="${tileW}" height="${tileH}" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1.2"/>
          <rect class="t-dot" x="${tileW - 14}" y="8" width="6" height="6" rx="1.5" fill="${iconColor}" opacity="0.8"/>
          <g transform="translate(${(tileW - 32) / 2}, 19)">${iconG}</g>
          <text x="${tileW / 2}" y="76" text-anchor="middle" font-size="12" font-weight="700" fill="${theme.text}">${esc(label)}</text>
        </g>
      </g>`;
    })
    .join('');

  const animRules = items
    .map((_, i) => {
      const s = (i * 3.5).toFixed(1);
      const e = Math.min(100, i * 3.5 + 35).toFixed(1);
      return `.t${i}{animation:tFlip_${i} 1.8s ease-out 1 forwards;transform-box:fill-box;transform-origin:center;}
      @keyframes tFlip_${i}{0%{opacity:0;transform:scaleY(0.1);} ${s}%{opacity:0;transform:scaleY(0.1);} ${e}%{opacity:1;transform:scaleY(1);} 100%{opacity:1;transform:scaleY(1);}}`;
    })
    .join('\n') + `\n.t-dot{animation:tDotBreath 6.7s ease-in-out 2s infinite;}\n@keyframes tDotBreath{0%,100%{opacity:0.85;} 50%{opacity:0.45;}}`;

  const textAll = 'Stack & Tools' + items.map((t) => truncate(t.name, 14)).join('');
  const body = `
    ${cardHeader(40, 32, 'Stack & Tools', theme, theme.accent)}
    ${tiles}
  `;

  return svgShell({
    width: W,
    height: H,
    title: 'Stack & Tools',
    desc: items.map((t) => t.name).join(', '),
    textForFont: textAll,
    mode,
    theme,
    extraCss: animRules,
    body,
  });
}

// 4. STATS CARD (630 x 320, half width) — stacked block towers (log scale)
async function renderStats(mode, theme) {
  const W = 630;
  const H = 320;
  const metrics = [
    { label: 'Commits', value: ghData.commits, color: theme.accentAlt },
    { label: 'PRs', value: ghData.prs, color: theme.accent },
    { label: 'Issues', value: ghData.issues, color: theme.accentAlt },
    { label: 'Stars', value: ghData.stars, color: theme.accent },
    { label: 'Repos', value: ghData.repos, color: theme.accentAlt },
  ];

  const maxBlocks = 8;
  const logMax = Math.max(1, ...metrics.map((m) => Math.log10(m.value + 1)));
  const blockW = 70;
  const blockH = 17;
  const blockGap = 4;
  const colGap = 28;
  const startX = 68;
  const baseY = 266;
  const glowAttr = mode === 'dark' ? ' filter="url(#glow)"' : '';

  const towers = metrics
    .map((m, i) => {
      const cx = startX + i * (blockW + colGap);
      const count = m.value === 0 ? 1 : Math.max(1, Math.min(maxBlocks, Math.round((Math.log10(m.value + 1) / logMax) * maxBlocks)));
      const blocks = [];
      for (let b = 0; b < count; b++) {
        const by = baseY - (b + 1) * (blockH + blockGap);
        const isTop = m.value > 0 && b === count - 1;
        const shade =
          m.value === 0
            ? theme.squares[0]
            : isTop
            ? m.color
            : m.color === theme.accentAlt
            ? theme.squares[Math.min(3, 1 + Math.floor((b / count) * 3))]
            : theme.squares[Math.min(4, 3 + (b % 2))];
        blocks.push(
          `<rect class="b${i}_${b}${isTop ? ' b-top' : ''}" x="${cx}" y="${by}" width="${blockW}" height="${blockH}" rx="4" fill="${shade}" stroke="${theme.card}" stroke-width="0.5"${isTop ? glowAttr : ''}/>`
        );
      }
      const valY = baseY - count * (blockH + blockGap) - 10;
      return `<g>
        ${blocks.join('')}
        <text class="v${i}" x="${cx + blockW / 2}" y="${valY}" text-anchor="middle" font-size="16" font-weight="700" fill="${theme.text}">${m.value}</text>
        <text x="${cx + blockW / 2}" y="${baseY + 22}" text-anchor="middle" font-size="12.5" font-weight="700" fill="${theme.muted}">${esc(m.label)}</text>
      </g>`;
    })
    .join('');

  const animRules = [];
  metrics.forEach((m, i) => {
    const count = m.value === 0 ? 1 : Math.max(1, Math.min(maxBlocks, Math.round((Math.log10(m.value + 1) / logMax) * maxBlocks)));
    for (let b = 0; b < count; b++) {
      const s = (i * 8 + b * 5).toFixed(1);
      const e = Math.min(100, i * 8 + b * 5 + 32).toFixed(1);
      animRules.push(
        `.b${i}_${b}{animation:drop_${i}_${b} 1.8s ease-out 1 forwards;}
        @keyframes drop_${i}_${b}{0%{opacity:0;transform:translateY(-24px);} ${s}%{opacity:0;transform:translateY(-24px);} ${e}%{opacity:1;transform:translateY(0);} 100%{opacity:1;transform:translateY(0);}}`
      );
    }
    const vs = Math.min(70, 35 + i * 8).toFixed(1);
    const ve = Math.min(100, Number(vs) + 25).toFixed(1);
    animRules.push(
      `.v${i}{animation:vPop_${i} 1.8s ease-out 1 forwards;}
      @keyframes vPop_${i}{0%{opacity:0;} ${vs}%{opacity:0;} ${ve}%{opacity:1;} 100%{opacity:1;}}`
    );
  });
  animRules.push(
    `.b-top{animation:topBreath 7.1s ease-in-out 2s infinite;}
    @keyframes topBreath{0%,100%{filter:brightness(1);} 50%{filter:brightness(1.22);}}`
  );

  const textAll = 'Stats (log scale)Sample data' + metrics.map((m) => `${m.label}${m.value}`).join('');
  const body = `
    ${cardHeader(32, 28, 'Stats (log scale)', theme, theme.accentAlt)}
    ${ghData.isSample ? sampleBadge(W - 124, 22, theme) : ''}
    <line x1="40" y1="${baseY}" x2="${W - 40}" y2="${baseY}" stroke="${theme.border}" stroke-width="1.5"/>
    ${towers}
  `;

  return svgShell({
    width: W,
    height: H,
    title: 'GitHub Stats',
    desc: metrics.map((m) => `${m.label}: ${m.value}`).join(', '),
    textForFont: textAll,
    mode,
    theme,
    extraCss: animRules.join('\n'),
    body,
  });
}

// 5. LANGUAGES CARD (630 x 320, half width) — 10x10 waffle grid
async function renderLanguages(mode, theme) {
  const W = 630;
  const H = 320;
  const totalBytes = ghData.languages.reduce((s, l) => s + l.size, 0) || 1;
  const top = ghData.languages.slice(0, 6).map((l) => ({
    ...l,
    pct: Math.round((l.size / totalBytes) * 100),
    color: config.languageColors[l.name] || l.color || theme.accentAlt,
  }));
  const sum = top.reduce((s, l) => s + l.pct, 0);
  if (top.length && sum !== 100) {
    top[0].pct = Math.max(0, top[0].pct + (100 - sum));
  }

  const cells = [];
  for (const l of top) {
    for (let k = 0; k < l.pct && cells.length < 100; k++) {
      cells.push(l.color);
    }
  }
  while (cells.length < 100) cells.push(theme.squares[0]);

  const gX = 36;
  const gY = 72;
  const cSize = 17;
  const cGap = 4;
  const step = cSize + cGap;

  const rects = cells
    .map((color, idx) => {
      const col = idx % 10;
      const row = Math.floor(idx / 10);
      const bucket = Math.floor(idx / 5);
      return `<rect class="l${bucket}" x="${gX + col * step}" y="${gY + row * step}" width="${cSize}" height="${cSize}" rx="3.5" fill="${color}"/>`;
    })
    .join('');

  const legX = gX + 10 * step + 40;
  const legend = top
    .map((l, i) => {
      const ly = gY + 18 + i * 33;
      return `<g transform="translate(${legX}, ${ly})">
        <rect class="lang-dot" x="0" y="-10" width="14" height="14" rx="3" fill="${l.color}"/>
        <text x="24" y="2" font-size="14" font-weight="700" fill="${theme.text}">${esc(truncate(l.name, 16))}</text>
        <text x="${W - legX - 36}" y="2" text-anchor="end" font-size="14" font-weight="700" fill="${theme.muted}">${l.pct}%</text>
      </g>`;
    })
    .join('');

  const animRules = Array.from({ length: 20 }, (_, i) => {
    const s = (i * 3.2).toFixed(1);
    const e = Math.min(100, i * 3.2 + 30).toFixed(1);
    return `.l${i}{animation:wFill_${i} 1.9s ease-out 1 forwards;transform-box:fill-box;transform-origin:center;}
    @keyframes wFill_${i}{0%{opacity:0.12;transform:scale(0.6);} ${s}%{opacity:0.12;transform:scale(0.6);} ${e}%{opacity:1;transform:scale(1);} 100%{opacity:1;transform:scale(1);}}`;
  }).join('\n') + `\n.lang-dot{animation:langBreath 8.3s ease-in-out 2s infinite;}\n@keyframes langBreath{0%,100%{opacity:1;} 50%{opacity:0.72;}}`;

  const textAll = 'Languages (1% / square)Sample data' + top.map((l) => `${truncate(l.name, 16)}${l.pct}%`).join('');
  const body = `
    ${cardHeader(32, 28, 'Languages (1% / square)', theme, theme.accent)}
    ${ghData.isSample ? sampleBadge(W - 124, 22, theme) : ''}
    ${rects}
    ${legend}
  `;

  return svgShell({
    width: W,
    height: H,
    title: 'Top Languages',
    desc: top.map((l) => `${l.name} ${l.pct}%`).join(', '),
    textForFont: textAll,
    mode,
    theme,
    extraCss: animRules,
    body,
  });
}

// 6. STREAK CARD (1280 x 268) — full year graph batched into <path>s + longest streak neon highlight
async function renderStreak(mode, theme) {
  const W = 1280;
  const H = 268;
  const weeks = ghData.weeks || [];
  const longest = ghData.streaks?.longest || { count: 0, start: null, end: null };
  const current = ghData.streaks?.current || { count: 0, start: null, end: null };
  const total = ghData.totalContributions || 0;
  const glowAttr = mode === 'dark' ? 'filter="url(#glow)"' : '';

  const cell = 11.5;
  const gap = 3;
  const step = cell + gap;
  const gX = 40;
  const gY = 82;

  const maxCount = Math.max(1, ...weeks.flatMap((w) => (w.contributionDays || []).map((d) => d.contributionCount)));

  const streakDates = [];
  const calItems = [];
  for (let wi = 0; wi < weeks.length; wi++) {
    const days = weeks[wi].contributionDays || [];
    for (let di = 0; di < days.length; di++) {
      const d = days[di];
      const x = gX + wi * step;
      const y = gY + d.weekday * step;
      const lvl = d.contributionCount === 0 ? 0 : Math.min(3, Math.ceil((d.contributionCount / maxCount) * 3));
      const inLongest = longest.start && longest.end && d.date >= longest.start && d.date <= longest.end;
      if (inLongest) {
        const sIdx = streakDates.length;
        streakDates.push(d.date);
        const wIdx = Math.min(14, Math.floor((sIdx / Math.max(1, longest.count)) * 15));
        calItems.push({
          x,
          y,
          w: cell,
          h: cell,
          r: 2.5,
          fill: theme.accent,
          cls: `st${wIdx}`,
          extra: glowAttr,
        });
      } else {
        calItems.push({
          x,
          y,
          w: cell,
          h: cell,
          r: 2.5,
          fill: theme.squares[lvl],
          cls: '',
        });
      }
    }
  }

  const statX = gX + Math.max(53, weeks.length) * step + 36;
  const statW = W - statX - 40;
  const statBox = (y, label, val, sub, color, extraCls = '') => `<g transform="translate(${statX}, ${y})">
    <rect x="0" y="0" width="${statW}" height="58" rx="9" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
    <rect${extraCls ? ` class="${extraCls}"` : ''} x="0" y="10" width="4" height="38" rx="2" fill="${color}"/>
    <text x="16" y="26" font-size="11.5" font-weight="700" fill="${theme.muted}">${esc(label)}</text>
    <text${extraCls ? ` class="${extraCls}"` : ''} x="16" y="47" font-size="19" font-weight="700" fill="${theme.text}">${esc(val)}</text>
    ${sub ? `<text x="${statW - 14}" y="44" text-anchor="end" font-size="11" font-weight="400" fill="${theme.muted}">${esc(sub)}</text>` : ''}
  </g>`;

  const longestDates = longest.start && longest.end ? `${longest.start} → ${longest.end}` : '—';
  const currentDates = current.start && current.end ? `${current.start} → ${current.end}` : '—';

  const animRules = Array.from({ length: 15 }, (_, i) => {
    const s = (i * 4).toFixed(1);
    const e = Math.min(100, i * 4 + 35).toFixed(1);
    return `.st${i}{animation:stLit_${i} 2.0s ease-out 1 forwards, stBreath 5.9s ease-in-out 2.2s infinite;}
    @keyframes stLit_${i}{0%{fill:${theme.squares[2]};opacity:0.75;} ${s}%{fill:${theme.squares[2]};opacity:0.75;} ${e}%{fill:${theme.accent};opacity:1;} 100%{fill:${theme.accent};opacity:1;}}`;
  }).join('\n') + `\n@keyframes stBreath{0%,100%{opacity:1;filter:brightness(1);} 50%{opacity:0.82;filter:brightness(1.25);}}\n.streak-longest{animation:stBreath 5.9s ease-in-out 2.2s infinite;}`;

  const legendY = gY + 7 * step + 22;
  const textAll = `Contribution StreakSample dataTOTAL CONTRIBUTIONS${total}last 12 monthsCURRENT STREAK${current.count} days${currentDates}LONGEST STREAK${longest.count} days${longestDates}LessMoreLongest streak`;

  const body = `
    ${cardHeader(40, 32, 'Contribution Streak', theme, theme.accentAlt)}
    ${ghData.isSample ? sampleBadge(statX - 108, 26, theme) : ''}
    <g>${batchRoundedRects(calItems)}</g>
    <g transform="translate(${gX}, ${legendY})">
      <text x="0" y="9" font-size="11" fill="${theme.muted}">Less</text>
      ${theme.squares.slice(0, 4).map((c, i) => `<rect x="${34 + i * 14}" y="0" width="10" height="10" rx="2" fill="${c}"/>`).join('')}
      <text x="94" y="9" font-size="11" fill="${theme.muted}">More</text>
      <rect x="148" y="0" width="10" height="10" rx="2" fill="${theme.accent}"/>
      <text x="164" y="9" font-size="11" font-weight="700" fill="${theme.muted}">Longest streak</text>
    </g>
    ${statBox(52, 'TOTAL CONTRIBUTIONS', `${total}`, 'last 12 months', theme.accentAlt)}
    ${statBox(120, 'CURRENT STREAK', `${current.count} days`, currentDates, theme.accentAlt)}
    ${statBox(188, 'LONGEST STREAK', `${longest.count} days`, longestDates, theme.accent, 'streak-longest')}
  `;

  return svgShell({
    width: W,
    height: H,
    title: 'Contribution Streak',
    desc: `Total contributions: ${total}, Current streak: ${current.count} days, Longest streak: ${longest.count} days`,
    textForFont: textAll,
    mode,
    theme,
    extraCss: animRules,
    body,
  });
}

// 7. PROJECTS HEADING (1280 x 76)
async function renderProjectsHeading(mode, theme) {
  const W = 1280;
  const H = 76;
  const extraCss = `.ph-in{animation:phIn 1.4s ease-out 1 forwards;}
  @keyframes phIn{0%{opacity:0.25;} 100%{opacity:1;}}
  .dot{animation:dPulse 4.7s ease-in-out infinite;}
  @keyframes dPulse{0%,100%{opacity:1;} 50%{opacity:0.65;}}`;
  const body = `
    <g class="ph-in" transform="translate(40, 29)">
      <rect class="dot" x="0" y="3" width="12" height="12" rx="3" fill="${theme.accentAlt}"/>
      <rect class="dot" x="16" y="3" width="12" height="12" rx="3" fill="${theme.accent}"/>
      <text x="42" y="15" font-size="16" font-weight="700" letter-spacing="0.08em" fill="${theme.text}">FEATURED PROJECTS</text>
      <text x="${W - 80}" y="15" text-anchor="end" font-size="13" font-weight="400" fill="${theme.muted}">click any card to open repo ↗</text>
    </g>
  `;
  return svgShell({
    width: W,
    height: H,
    title: 'Featured Projects',
    desc: 'Featured GitHub Repositories',
    textForFont: 'FEATURED PROJECTSclick any card to open repo ↗',
    mode,
    theme,
    extraCss,
    body,
  });
}

// 8. PROJECT CARD (630 x 196, half width) — enriched with live status, stars, and last push date
async function renderProject(proj, idx, mode, theme) {
  const W = 630;
  const H = 196;
  const liveMeta = ghData.repoMap?.[proj.name] || {};
  const language = liveMeta.language || proj.language || 'Code';
  const langColor = liveMeta.languageColor || config.languageColors[language] || theme.accentAlt;
  const liveUrl = liveMeta.homepageUrl || proj.liveUrl || null;
  const pushedAt = liveMeta.pushedAt || proj.pushedAt || null;
  const stars = liveMeta.stars ?? proj.stars ?? 0;

  const titleName = truncate(proj.name, 28);
  const descLines = wrapText(proj.description, 52).slice(0, 2);
  const accentBar = idx % 2 === 0 ? theme.accentAlt : theme.accent;

  let tx = 32;
  const tagsSvg = (proj.tags || [])
    .slice(0, 3)
    .map((rawTag) => {
      const t = truncate(rawTag, 14);
      const tw = t.length * 7.8 + 20;
      const el = `<g transform="translate(${tx}, 144)">
        <rect x="0" y="0" width="${tw}" height="24" rx="5" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
        <text x="${tw / 2}" y="16" text-anchor="middle" font-size="11.5" font-weight="700" fill="${theme.muted}">${esc(t)}</text>
      </g>`;
      tx += tw + 10;
      return el;
    })
    .join('');

  // Top-right badges: LIVE pill + stars + arrow
  let rightCursor = W - 32;
  const topRightParts = [];
  topRightParts.push(`<text x="${rightCursor}" y="47" text-anchor="end" font-size="18" font-weight="700" fill="${accentBar}">↗</text>`);
  rightCursor -= 26;

  if (stars > 0) {
    const sTxt = `★ ${stars}`;
    topRightParts.push(`<text x="${rightCursor}" y="46" text-anchor="end" font-size="12.5" font-weight="700" fill="${theme.accent}">${esc(sTxt)}</text>`);
    rightCursor -= sTxt.length * 8 + 14;
  }

  if (liveUrl) {
    const pillW = 62;
    topRightParts.push(`<g transform="translate(${rightCursor - pillW}, 30)">
      <rect x="0" y="0" width="${pillW}" height="22" rx="5" fill="${theme.squares[0]}" stroke="${theme.accentAlt}" stroke-width="1"/>
      <circle class="live-dot" cx="12" cy="11" r="3.2" fill="${theme.accentAlt}"/>
      <text x="21" y="15" font-size="11" font-weight="700" fill="${theme.accentAlt}">LIVE</text>
    </g>`);
  }

  const metaSuffix = pushedAt ? ` · ${pushedAt}` : '';
  const metaLabel = `${language}${metaSuffix}`;

  const delay = (idx * 0.14).toFixed(2);
  const extraCss = `.pc{animation:pIn 1.5s ease-out ${delay}s 1 both;}
  @keyframes pIn{0%{opacity:0.2;} 100%{opacity:1;}}
  .live-dot{animation:livePulse 2.8s ease-in-out infinite;}
  @keyframes livePulse{0%,100%{opacity:1;} 50%{opacity:0.32;}}`;

  const textAll = `${titleName}${descLines.join('')}${metaLabel}${(proj.tags || []).join('')}LIVE★${stars}↗`;
  const body = `
    <rect x="0" y="18" width="5" height="${H - 36}" rx="2.5" fill="${accentBar}"/>
    <g class="pc">
      <text x="32" y="47" font-size="19.5" font-weight="700" fill="${theme.text}">${esc(titleName)}</text>
      ${topRightParts.join('')}
      ${descLines.map((ln, i) => `<text x="32" y="${80 + i * 24}" font-size="14" fill="${theme.muted}">${esc(ln)}</text>`).join('')}
      <g transform="translate(${W - 32}, 160)">
        <text x="0" y="0" text-anchor="end" font-size="12.5" font-weight="700" fill="${theme.text}">${esc(metaLabel)}</text>
        <circle cx="${-(metaLabel.length * 7.7 + 12)}" cy="-4" r="5" fill="${langColor}"/>
      </g>
      ${tagsSvg}
    </g>
  `;

  return svgShell({
    width: W,
    height: H,
    title: `${proj.name} — ${proj.description}`,
    desc: `${proj.name} (${language}): ${proj.description}`,
    textForFont: textAll,
    mode,
    theme,
    extraCss,
    body,
  });
}

// 9. LINK BUTTON CARD (300 x 84)
async function renderLink(link, idx, mode, theme) {
  const W = 300;
  const H = 84;
  const accent = idx % 2 === 0 ? theme.accentAlt : theme.accent;
  const label = truncate(link.label, 18);
  const handle = truncate(link.handle, 24);
  const delay = (idx * 0.12).toFixed(2);
  const iconDelay = (idx * 0.7).toFixed(1);
  const extraCss = `.lk{animation:lIn 1.4s ease-out ${delay}s 1 both;}
  @keyframes lIn{0%{opacity:0.25;} 100%{opacity:1;}}
  .lk-icon{animation:lkBreath 7.7s ease-in-out ${iconDelay}s infinite;}
  @keyframes lkBreath{0%,100%{opacity:1;} 50%{opacity:0.75;}}`;

  const body = `
    <g class="lk">
      <rect x="18" y="18" width="48" height="48" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
      <g class="lk-icon" transform="translate(30, 30)">${renderIconSvg(link.icon, 24, accent)}</g>
      <text x="80" y="38" font-size="15.5" font-weight="700" fill="${theme.text}">${esc(label)}</text>
      <text x="80" y="57" font-size="12" font-weight="400" fill="${theme.muted}">${esc(handle)}</text>
    </g>
  `;

  return svgShell({
    width: W,
    height: H,
    title: `${link.label} (${link.handle})`,
    desc: `${link.label}: ${link.handle}`,
    textForFont: label + handle,
    mode,
    theme,
    extraCss,
    body,
  });
}

// 10. FOOTER CARD (1280 x 96) — progress bar + sync/timezone telemetry
async function renderFooter(mode, theme) {
  const W = 1280;
  const H = 96;
  const barCount = 24;
  const barX = 330;
  const barW = 16;
  const barGap = 5;
  const glowAttr = mode === 'dark' ? ' filter="url(#glow)"' : '';

  const squares = Array.from({ length: barCount }, (_, i) => {
    const color = i < barCount * 0.65 ? theme.accentAlt : theme.accent;
    return `<rect class="f${i}" x="${barX + i * (barW + barGap)}" y="39" width="${barW}" height="18" rx="3.5" fill="${color}"${i >= barCount - 3 ? glowAttr : ''}/>`;
  }).join('');

  const animRules = Array.from({ length: barCount }, (_, i) => {
    const s = (i * 3.0).toFixed(1);
    const e = Math.min(100, i * 3.0 + 25).toFixed(1);
    return `.f${i}{animation:fBar_${i} 1.8s ease-out 1 forwards;}
    @keyframes fBar_${i}{0%{fill:${theme.squares[0]};opacity:0.6;} ${s}%{fill:${theme.squares[0]};opacity:0.6;} ${e}%{opacity:1;} 100%{opacity:1;}}`;
  }).join('\n');

  const extraCss = `
    .done{animation:dShow 1.8s ease-out 1 forwards;}
    @keyframes dShow{0%{opacity:0;} 60%{opacity:0;} 100%{opacity:1;}}
    .term-cur{animation:termBlink 1.1s steps(2, start) infinite;}
    @keyframes termBlink{0%,49%{opacity:1;} 50%,100%{opacity:0.15;}}
    ${animRules}
  `;

  const syncStamp = ghData.fetchedAt ? ghData.fetchedAt.slice(0, 10) : config.timezone || 'UTC-4';
  const rightText = `Everything up-to-date · ${syncStamp}`;

  const body = `
    <text x="40" y="54" font-size="16" font-weight="700" fill="${theme.text}">$ git push origin main</text>
    <rect class="term-cur" x="258" y="40" width="9" height="17" rx="1.5" fill="${theme.accent}"${glowAttr}/>
    ${squares}
    <text class="done" x="${W - 40}" y="54" text-anchor="end" font-size="14.5" font-weight="700" fill="${theme.accentAlt}">${esc(rightText)}</text>
  `;

  return svgShell({
    width: W,
    height: H,
    title: `git push origin main — ${rightText}`,
    desc: rightText,
    textForFont: `$ git push origin main${rightText}`,
    mode,
    theme,
    extraCss,
    body,
  });
}

// Render all cards in light & dark modes
await mkdir(cardsDir, { recursive: true });

for (const mode of ['light', 'dark']) {
  const theme = config.theme[mode];
  await writeFile(path.join(cardsDir, `header-${mode}.svg`), await renderHeader(mode, theme), 'utf8');
  await writeFile(path.join(cardsDir, `about-${mode}.svg`), await renderAbout(mode, theme), 'utf8');
  await writeFile(path.join(cardsDir, `stack-${mode}.svg`), await renderStack(mode, theme), 'utf8');
  await writeFile(path.join(cardsDir, `stats-${mode}.svg`), await renderStats(mode, theme), 'utf8');
  await writeFile(path.join(cardsDir, `languages-${mode}.svg`), await renderLanguages(mode, theme), 'utf8');
  await writeFile(path.join(cardsDir, `streak-${mode}.svg`), await renderStreak(mode, theme), 'utf8');
  await writeFile(path.join(cardsDir, `projects-heading-${mode}.svg`), await renderProjectsHeading(mode, theme), 'utf8');
  for (let i = 0; i < config.projects.length; i++) {
    await writeFile(path.join(cardsDir, `project-${i + 1}-${mode}.svg`), await renderProject(config.projects[i], i, mode, theme), 'utf8');
  }
  for (let i = 0; i < config.links.length; i++) {
    await writeFile(path.join(cardsDir, `link-${i + 1}-${mode}.svg`), await renderLink(config.links[i], i, mode, theme), 'utf8');
  }
  await writeFile(path.join(cardsDir, `footer-${mode}.svg`), await renderFooter(mode, theme), 'utf8');
}

// Helper for single-line <picture> tag so GitHub CommonMark never splits <picture> inside inline <a> tags
function pictureTag(base, alt, width) {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${base}-dark.svg"><img alt="${esc(alt)}" src="profile/cards/${base}-light.svg" width="${width}"></picture>`;
}

const textProjectsList = config.projects
  .map((p) => {
    const live = (ghData.repoMap?.[p.name]?.homepageUrl || p.liveUrl)
      ? ` · [Live Demo](${ghData.repoMap?.[p.name]?.homepageUrl || p.liveUrl})`
      : '';
    return `- **[${p.name}](${p.url})** (${p.language})${live} — ${p.description}`;
  })
  .join('\n');

const textLinksList = config.links.map((l) => `[${l.label} (${l.handle})](${l.url})`).join(' · ');
const textStackList = config.stack.map((s) => s.name).join(' · ');

const readme = `<div align="center">
<p align="center">
  ${pictureTag('header', `${config.shortName} — ${config.role}`, '100%')}
</p>
<p align="center">
  ${pictureTag('about', 'About — git log graph', '100%')}
</p>
<p align="center">
  ${pictureTag('stack', 'Stack & Tools', '100%')}
</p>
<p align="center">
  ${pictureTag('stats', 'GitHub Stats', '49%')}
  ${pictureTag('languages', 'Top Languages', '49%')}
</p>
<p align="center">
  ${pictureTag('streak', 'Contribution Streak', '100%')}
</p>
<p align="center">
  ${pictureTag('projects-heading', 'Featured Projects', '100%')}
</p>
<p align="center">
  <a href="${config.projects[0].url}">${pictureTag('project-1', config.projects[0].name, '49%')}</a>
  <a href="${config.projects[1].url}">${pictureTag('project-2', config.projects[1].name, '49%')}</a>
</p>
<p align="center">
  <a href="${config.projects[2].url}">${pictureTag('project-3', config.projects[2].name, '49%')}</a>
  <a href="${config.projects[3].url}">${pictureTag('project-4', config.projects[3].name, '49%')}</a>
</p>
<p align="center">
  <a href="${config.links[0].url}">${pictureTag('link-1', config.links[0].label, '23%')}</a>
  <a href="${config.links[1].url}">${pictureTag('link-2', config.links[1].label, '23%')}</a>
  <a href="${config.links[2].url}">${pictureTag('link-3', config.links[2].label, '23%')}</a>
  <a href="${config.links[3].url}">${pictureTag('link-4', config.links[3].label, '23%')}</a>
</p>
<p align="center">
  ${pictureTag('footer', 'git push origin main — Everything up-to-date', '100%')}
</p>
</div>

<details>
<summary>⚡ Versão em texto, demos ao vivo &amp; contatos (Acessibilidade / SEO)</summary>

### ${config.shortName} — ${config.role}
📍 **${config.location}** (${config.timezone || 'UTC-4'})${config.company ? ` · ⚡ **${config.company}**` : ''}

**Stack:** ${textStackList}

**Projetos em destaque:**
${textProjectsList}

**Contato &amp; Redes:** ${textLinksList}

</details>
`;

await writeFile(path.join(rootDir, 'README.md'), readme, 'utf8');

// Local preview page for light & dark at GitHub README width
const previewCards = (mode) => `
  <img src="cards/header-${mode}.svg" alt="Header" width="100%" />
  <img src="cards/about-${mode}.svg" alt="About" width="100%" />
  <img src="cards/stack-${mode}.svg" alt="Stack" width="100%" />
  <div class="row">
    <img src="cards/stats-${mode}.svg" alt="Stats" width="49%" />
    <img src="cards/languages-${mode}.svg" alt="Languages" width="49%" />
  </div>
  <img src="cards/streak-${mode}.svg" alt="Streak" width="100%" />
  <img src="cards/projects-heading-${mode}.svg" alt="Projects Heading" width="100%" />
  <div class="row">
    <a href="${config.projects[0].url}" target="_blank" rel="noreferrer"><img src="cards/project-1-${mode}.svg" alt="${esc(config.projects[0].name)}" width="100%" /></a>
    <a href="${config.projects[1].url}" target="_blank" rel="noreferrer"><img src="cards/project-2-${mode}.svg" alt="${esc(config.projects[1].name)}" width="100%" /></a>
  </div>
  <div class="row">
    <a href="${config.projects[2].url}" target="_blank" rel="noreferrer"><img src="cards/project-3-${mode}.svg" alt="${esc(config.projects[2].name)}" width="100%" /></a>
    <a href="${config.projects[3].url}" target="_blank" rel="noreferrer"><img src="cards/project-4-${mode}.svg" alt="${esc(config.projects[3].name)}" width="100%" /></a>
  </div>
  <div class="row links">
    ${config.links.map((l, i) => `<a href="${l.url}" target="_blank" rel="noreferrer"><img src="cards/link-${i + 1}-${mode}.svg" alt="${esc(l.label)}" width="100%" /></a>`).join('\n    ')}
  </div>
  <img src="cards/footer-${mode}.svg" alt="Footer" width="100%" />
`;

const previewHtml = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${esc(config.shortName)} — GitHub Profile Cards Preview</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0d1117; color: #e6edf3; }
    .toolbar { position: sticky; top: 0; z-index: 10; display: flex; gap: 10px; justify-content: center; padding: 12px; background: rgba(13,17,23,.92); backdrop-filter: blur(8px); border-bottom: 1px solid #30363d; }
    button { cursor: pointer; padding: 7px 14px; border-radius: 6px; border: 1px solid #30363d; background: #21262d; color: #e6edf3; font-weight: 600; }
    button.active { border-color: #39FF14; color: #39FF14; }
    main { display: flex; flex-direction: column; align-items: center; gap: 36px; padding: 28px 16px 60px; }
    .frame { width: min(910px, 100%); padding: 28px; border-radius: 12px; border: 1px solid #30363d; display: flex; flex-direction: column; gap: 12px; }
    .frame.dark { background: #0d1117; border-color: #30363d; }
    .frame.light { background: #ffffff; border-color: #d0d7de; color: #24292f; }
    .label { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; opacity: .7; margin-bottom: 4px; }
    .row { display: flex; justify-content: space-between; gap: 1.5%; }
    .row > a { width: 49%; display: block; }
    .row.links > a { width: 23.8%; display: block; }
    img { display: block; height: auto; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <div class="toolbar">
    <button id="btn-both" class="active" onclick="setView('both')">Light + Dark</button>
    <button id="btn-dark" onclick="setView('dark')">Dark only</button>
    <button id="btn-light" onclick="setView('light')">Light only</button>
  </div>
  <main>
    <section id="sec-dark" class="frame dark">
      <div class="label">Dark mode · GitHub README width (910px)</div>
      ${previewCards('dark')}
    </section>
    <section id="sec-light" class="frame light">
      <div class="label">Light mode · GitHub README width (910px)</div>
      ${previewCards('light')}
    </section>
  </main>
  <script>
    function setView(v) {
      document.getElementById('sec-dark').classList.toggle('hidden', v === 'light');
      document.getElementById('sec-light').classList.toggle('hidden', v === 'dark');
      for (const k of ['both', 'dark', 'light']) {
        document.getElementById('btn-' + k).classList.toggle('active', k === v);
      }
    }
  </script>
</body>
</html>
`;

await writeFile(path.join(__dirname, 'preview.html'), previewHtml, 'utf8');
console.log('[profile/render] Rendered all light & dark SVG cards, README.md, and profile/preview.html');
