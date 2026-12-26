// Makes PNG icons from icon.svg: node kit/scripts/make-icons.mjs <public folder>
// iPhones ignore SVG icons. Draw icon.svg as a full square, without rounded or
// transparent corners, and keep the design within the middle 80%: each phone
// cuts the square to its own shape. Run by hand, and commit the results.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const dir = process.argv[2];
if (!dir) throw new Error('usage: node kit/scripts/make-icons.mjs <public folder>');
const svg = readFileSync(join(dir, 'icon.svg')).toString('base64');
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM });
const page = await browser.newPage();
for (const size of [180, 192, 512]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<body style="margin:0"><img style="display:block" width="${size}" height="${size}" src="data:image/svg+xml;base64,${svg}">`,
  );
  await page.locator('img').evaluate((image) => image.decode());
  await page.screenshot({ path: join(dir, `icon-${size}.png`) });
}
await browser.close();
