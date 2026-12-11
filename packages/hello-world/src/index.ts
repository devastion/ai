import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineExtensionConfig } from '@devastion/config/extension';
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
import { name, schema } from './config.ts';

// Print mode has no UI (ctx.hasUI is false), so write the reply to stdout there.
function reply(ctx: ExtensionContext | undefined, text: string): void {
  if (ctx?.hasUI) {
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
  const config = defineExtensionConfig(pi, { name, schema });
  // The session's context, for notifications that do not come from a command (live reload).
  let session: ExtensionContext | undefined;
  pi.on('session_start', (_event, ctx) => {
    session = ctx;
  });
  pi.on('session_shutdown', () => {
    session = undefined;
  });
  config.onChange((next, prev) => {
    if (next.greeting !== prev.greeting) {
      reply(session, `hello-world: greeting is now "${next.greeting}"`);
    }
  });

  pi.registerCommand('hello', {
    description: `Say hello from ${APP_NAME}; "/hello paths" lists its directories, "/hello config" its options`,
    handler: async (args, ctx) => {
      const { greeting, showPaths } = config.get();
      const command = args.trim();
      if (command === 'config') {
        const sources = config.sources();
        const files = config.files();
        reply(
          ctx,
          [
            `${name} options:`,
            ...Object.entries(config.get()).map(
              ([key, value]) =>
                `  ${key}: ${JSON.stringify(value)} (${sources[key] ?? 'default'})`,
            ),
            'files:',
            ...Object.entries(files).map(
              ([layer, path]) => `  ${layer}: ${path}`,
            ),
          ].join('\n'),
        );
        return;
      }
      if (command !== 'paths') {
        reply(ctx, `${greeting} from ${APP_NAME}`);
        return;
      }
      if (!showPaths) {
        reply(ctx, 'paths are hidden (hello-world option showPaths: false)');
        return;
      }
      const extensionDir = join(getDataDir(), 'extensions', name);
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
