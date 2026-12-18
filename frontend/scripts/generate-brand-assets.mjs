import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

/**
 * TERAVA Real Estate — ARQVA-Inspired Swiss Architectural Brand Asset Generator.
 * - Wordmark: Tight-tracked Swiss geometric sans "TERAVA" (-0.055em).
 * - Monogram: Razor-sharp modernist geometric "T" with Terracotta (#9E2F20) architectural datum accent.
 * Palette: Charcoal #1B1B19 · Warm Limestone #F1EEE8 · Terracotta #9E2F20 · Hairline #C9C4BA.
 */
const directory = new URL('../public/brand/', import.meta.url);
await mkdir(directory, { recursive: true });

await unlink(new URL('terava-icon-lavender.svg', directory)).catch(() => {});

const PALETTE = {
  charcoal: '#1B1B19',
  deep: '#121210',
  limestone: '#F1EEE8',
  stone: '#E2DDD3',
  hairline: '#C9C4BA',
  terracotta: '#9E2F20',
};

/**
 * Clean Swiss Neo-Grotesque geometric uppercase glyphs on 100-unit cap height.
 */
const SWISS_GLYPHS = {
  T: { w: 72, d: 'M 0 0 H 72 V 14 H 44 V 100 H 28 V 14 H 0 Z' },
  E: { w: 62, d: 'M 0 0 H 60 V 14 H 16 V 43 H 54 V 57 H 16 V 86 H 62 V 100 H 0 Z' },
  R: {
    w: 70,
    d: 'M 0 0 H 39 C 56 0 66 10 66 26 C 66 39 58 48 45 51 L 68 100 H 50 L 30 54 H 16 V 100 H 0 Z M 16 14 V 41 H 37 C 46 41 50 36 50 27.5 C 50 19 46 14 37 14 Z',
  },
  A: {
    w: 78,
    d: 'M 30 0 H 48 L 78 100 H 61 L 54 74 H 24 L 17 100 H 0 Z M 28 60 H 50 L 39 18 Z',
  },
  V: { w: 76, d: 'M 0 0 H 17 L 38 78 L 59 0 H 76 L 47 100 H 29 Z' },
};

function renderSwissWordmark(text, color, tracking = 8) {
  let x = 0;
  const parts = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const g = SWISS_GLYPHS[ch];
    if (i > 0) {
      const prev = text[i - 1];
      let kern = 0;
      if (prev === 'A' && ch === 'V') kern = -12;
      else if (prev === 'V' && ch === 'A') kern = -12;
      else if (prev === 'T' && ch === 'E') kern = -3;
      else if (prev === 'R' && ch === 'A') kern = -4;
      x += tracking + kern;
    }
    parts.push(`<path d="${g.d}" transform="translate(${x.toFixed(1)}, 0)" fill-rule="evenodd"/>`);
    x += g.w;
  }
  return { svg: `<g fill="${color}">${parts.join('')}</g>`, width: x };
}

/**
 * Swiss Modernist Architectural "T" Monogram (160x160 coordinate space).
 * Crisp cantilevered beam + monolith vertical column + signature Terracotta (#9E2F20) datum block.
 */
function swissTMonogram(theme) {
  const isDark = theme === 'dark' || theme === 'mono-white';
  const primary = isDark ? PALETTE.limestone : PALETTE.charcoal;
  const accent =
    theme === 'mono-navy' ? PALETTE.charcoal : theme === 'mono-white' ? PALETTE.limestone : PALETTE.terracotta;

  return `
    <!-- Razor-sharp Swiss horizontal lintel beam -->
    <rect x="22" y="24" width="116" height="22" fill="${primary}"/>
    <!-- Solid architectural vertical monolith stem -->
    <rect x="67" y="54" width="26" height="82" fill="${primary}"/>
    <!-- Signature ARQVA Terracotta architectural datum square on right datum axis -->
    <rect x="116" y="54" width="22" height="22" fill="${accent}"/>
  `;
}

function buildHorizontal(theme) {
  const isDark = theme === 'dark' || theme === 'mono-white';
  const wordColor = isDark ? PALETTE.limestone : PALETTE.charcoal;
  const wm = renderSwissWordmark('TERAVA', wordColor, 8);
  const padX = 16;
  const padY = 26;
  const totalW = Math.ceil(wm.width + padX * 2);
  const totalH = 152;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" fill="none">
  <g transform="translate(${padX}, ${padY})">${wm.svg}</g>
</svg>\n`;
}

function buildVertical(theme) {
  const isDark = theme === 'dark' || theme === 'mono-white';
  const wordColor = isDark ? PALETTE.limestone : PALETTE.charcoal;
  const wm = renderSwissWordmark('TERAVA', wordColor, 10);
  const width = 480;
  const height = 340;
  const wmScale = 0.62;
  const wmX = (width - wm.width * wmScale) / 2;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">
  <g transform="translate(160, 24)">${swissTMonogram(theme)}</g>
  <g transform="translate(${wmX.toFixed(1)}, 222) scale(${wmScale})">${wm.svg}</g>
</svg>\n`;
}

function buildWordmarkOnly(theme) {
  return buildHorizontal(theme);
}

function buildMark(theme) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 160 160" fill="none">
  ${swissTMonogram(theme)}
</svg>\n`;
}

function buildTileIcon(variant) {
  const isDarkTile = variant === 'navy';
  const fill = isDarkTile ? PALETTE.charcoal : PALETTE.limestone;
  const border = isDarkTile ? '#32322E' : PALETTE.hairline;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 160 160" fill="none">
  <rect x="0" y="0" width="160" height="160" rx="2" fill="${fill}"/>
  <rect x="2" y="2" width="156" height="156" rx="1" fill="none" stroke="${border}" stroke-width="2.5"/>
  <g transform="translate(12, 12) scale(0.85)">${swissTMonogram(isDarkTile ? 'dark' : 'light')}</g>
</svg>\n`;
}

const assets = [
  { name: 'terava-horizontal', svg: buildHorizontal('light'), pngW: 1600 },
  { name: 'terava-horizontal-light', svg: buildHorizontal('light'), pngW: 1600 },
  { name: 'terava-horizontal-dark', svg: buildHorizontal('dark'), pngW: 1600 },
  { name: 'terava-vertical-light', svg: buildVertical('light'), pngW: 960 },
  { name: 'terava-vertical-dark', svg: buildVertical('dark'), pngW: 960 },
  { name: 'terava-mark', svg: buildMark('light'), pngW: 512 },
  { name: 'terava-mark-light', svg: buildMark('light'), pngW: 512 },
  { name: 'terava-mark-dark', svg: buildMark('dark'), pngW: 512 },
  { name: 'terava-monochrome-navy', svg: buildHorizontal('mono-navy'), pngW: 1600 },
  { name: 'terava-monochrome-white', svg: buildHorizontal('mono-white'), pngW: 1600 },
  { name: 'terava-mark-monochrome-navy', svg: buildMark('mono-navy'), pngW: 512 },
  { name: 'terava-mark-monochrome-white', svg: buildMark('mono-white'), pngW: 512 },
  { name: 'terava-icon-navy', svg: buildTileIcon('navy'), pngW: 512 },
  { name: 'terava-icon-white', svg: buildTileIcon('white'), pngW: 512 },
  { name: 'terava-wordmark', svg: buildWordmarkOnly('light'), pngW: 1200 },
  { name: 'terava-wordmark-dark', svg: buildWordmarkOnly('dark'), pngW: 1200 },
  { name: 'favicon', svg: buildTileIcon('navy'), pngW: 512 },
];

for (const asset of assets) {
  await writeFile(new URL(`${asset.name}.svg`, directory), asset.svg, 'utf8');
  await sharp(Buffer.from(asset.svg), { density: 240 })
    .resize({ width: asset.pngW })
    .png({ compressionLevel: 9 })
    .toFile(fileURLToPath(new URL(`${asset.name}.png`, directory)));
}

const favSvg = buildTileIcon('navy');
for (const [filename, size] of [
  ['favicon-16x16.png', 16],
  ['favicon-32x32.png', 32],
  ['favicon-64x64.png', 64],
  ['apple-touch-icon.png', 180],
]) {
  await sharp(Buffer.from(favSvg), { density: 300 })
    .resize({ width: size, height: size })
    .png({ compressionLevel: 9 })
    .toFile(fileURLToPath(new URL(filename, directory)));
}

console.log(`Generated ${assets.length} ARQVA-style Swiss brand SVG+PNG assets and 4 favicon PNGs`);
