import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const SOURCE_SVG = path.join(ROOT, 'public/assets/logos/pushtak-hub-orange-cream.svg');
const RESOURCES_DIR = path.join(ROOT, 'resources');
const CANVAS_SIZE = 1024;
// Flat background color matching DEFAULT_APP_LOGO_ID ('orange-cream') accent in src/lib/appLogos.ts
const THEME_BG_HEX = '#F27F29';
// Android adaptive icon safe zone (~66% of 108dp = ~72dp; 676px inside 1024px)
const SAFE_ZONE_SCALE = 0.66;

async function generateIcons() {
  const rawSvg = await fs.readFile(SOURCE_SVG, 'utf8');
  await fs.mkdir(RESOURCES_DIR, { recursive: true });

  // 1. Full-bleed 1024x1024 legacy/store icon (square corners so Android masks cleanly)
  const fullBleedSvg = rawSvg.replace(/rx="30"/, 'rx="0"');
  await sharp(Buffer.from(fullBleedSvg), { density: 576 })
    .resize(CANVAS_SIZE, CANVAS_SIZE)
    .png()
    .toFile(path.join(RESOURCES_DIR, 'icon.png'));

  // 2. Adaptive foreground: extract book paths on transparent canvas centered in ~66% safe zone
  const pathMatches = rawSvg.match(/<path\b[^>]*\/>/g);
  if (!pathMatches || pathMatches.length === 0) {
    throw new Error(`No <path> elements found in ${SOURCE_SVG}`);
  }
  const innerSize = Math.round(CANVAS_SIZE * SAFE_ZONE_SCALE);
  const offset = Math.round((CANVAS_SIZE - innerSize) / 2);
  const foregroundSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">${pathMatches.join('')}</svg>`;

  const foregroundGlyph = await sharp(Buffer.from(foregroundSvg), { density: 576 })
    .resize(innerSize, innerSize)
    .png()
    .toBuffer();

  await sharp({
    create: {
      width: CANVAS_SIZE,
      height: CANVAS_SIZE,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: foregroundGlyph, left: offset, top: offset }])
    .png()
    .toFile(path.join(RESOURCES_DIR, 'icon-foreground.png'));

  // 3. Flat adaptive background matching the Orange Cream theme accent (#F27F29)
  await sharp({
    create: {
      width: CANVAS_SIZE,
      height: CANVAS_SIZE,
      channels: 4,
      background: THEME_BG_HEX,
    },
  })
    .png()
    .toFile(path.join(RESOURCES_DIR, 'icon-background.png'));

  console.log('Generated resources/icon.png, resources/icon-foreground.png, and resources/icon-background.png (1024x1024)');
}

generateIcons().catch((err) => {
  console.error(err);
  process.exit(1);
});
