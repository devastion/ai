#!/usr/bin/env node
import { connectRunning } from './cdp.js';

async function main() {
  const expression = process.argv[2];
  if (expression === undefined) {
    console.error("usage: eval.js '<expression>'");
    process.exit(2);
  }

  const page = await connectRunning();
  try {
    const { result, exceptionDetails } = await page.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) {
      console.error(
        exceptionDetails.exception?.description ?? exceptionDetails.text,
      );
      process.exitCode = 1;
    } else if (typeof result.value === 'string') {
      process.stdout.write(`${result.value}\n`);
    } else if (result.value === undefined) {
      process.stdout.write(`${result.description ?? result.type}\n`);
    } else {
      process.stdout.write(`${JSON.stringify(result.value)}\n`);
    }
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
