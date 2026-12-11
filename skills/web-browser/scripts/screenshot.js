#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connectRunning, stateDir } from './cdp.js';

async function main() {
  const fullPage = process.argv.includes('--full-page');

  const page = await connectRunning();
  try {
    const params = { format: 'png' };
    if (fullPage) {
      const { cssContentSize } = await page.send('Page.getLayoutMetrics');
      params.captureBeyondViewport = true;
      params.clip = {
        x: 0,
        y: 0,
        width: cssContentSize.width,
        height: cssContentSize.height,
        scale: 1,
      };
    }
    const { data } = await page.send('Page.captureScreenshot', params);
    const path = join(stateDir(), `shot-${Date.now()}.png`);
    writeFileSync(path, Buffer.from(data, 'base64'));
    process.stdout.write(`${path}\n`);
  } finally {
    page.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
