import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  APP_NAME,
  getCacheDir,
  getConfigDir,
  getDataDir,
  getStateDir,
} from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

const EXTENSION_NAME = 'hello-world';

// Print mode has no UI (ctx.hasUI is false), so write the reply to stdout there.
function reply(ctx: ExtensionContext, text: string): void {
  if (ctx.hasUI) {
    ctx.ui.notify(text, 'info');
  } else {
    process.stdout.write(`${text}\n`);
  }
}

async function countGreeting(extensionDir: string): Promise<number> {
  const file = join(extensionDir, 'greetings.json');
  const saved: unknown = existsSync(file)
    ? JSON.parse(await readFile(file, 'utf8'))
    : undefined;
  const previous =
    typeof saved === 'object' &&
    saved !== null &&
    'count' in saved &&
    typeof saved.count === 'number'
      ? saved.count
      : 0;
  const count = previous + 1;
  await mkdir(extensionDir, { recursive: true });
  await writeFile(file, `${JSON.stringify({ count })}\n`);
  return count;
}

export default function helloWorld(pi: ExtensionAPI): void {
  pi.registerCommand('hello', {
    description: `Say hello from ${APP_NAME}; "/hello paths" lists its directories`,
    handler: async (args, ctx) => {
      if (args.trim() !== 'paths') {
        reply(ctx, `Hello from ${APP_NAME}`);
        return;
      }
      const extensionDir = join(getDataDir(), 'extensions', EXTENSION_NAME);
      const count = await countGreeting(extensionDir);
      reply(
        ctx,
        [
          `config: ${getConfigDir()}`,
          `data: ${getDataDir()}`,
          `state: ${getStateDir()}`,
          `cache: ${getCacheDir()}`,
          `extension: ${extensionDir}`,
          `greetings: ${count}`,
        ].join('\n'),
      );
    },
  });
}
