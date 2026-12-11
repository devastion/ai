#!/usr/bin/env node
import { connectRunning } from './cdp.js';

async function main() {
  const url = process.argv[2];
  if (!url) {
    console.error('usage: nav.js <url>');
    process.exit(2);
  }

  const page = await connectRunning();
  try {
    await page.send('Page.enable');
    const loaded = page.waitFor('Page.loadEventFired');
    const { errorText } = await page.send('Page.navigate', { url });
    if (errorText) {
      throw new Error(`navigation failed: ${errorText}`);
    }
    await loaded;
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
