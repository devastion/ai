import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isRecord } from '@devastion/pi-lib';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

import type { Core } from './core.ts';

type Settings = { allowScreenshots: boolean; allowClipboard: boolean };
const CAPTURE_TIMEOUT = 15_000;
const SHORT_TIMEOUT = 3000;
const ASK_TIMEOUT = 300_000;
const DATE_END = 10;
const TIME_START = 11;
const TIME_END = 19;
const SLUG_LIMIT = 40;
const UUID_LENGTH = 8;
// oxlint-disable-next-line eslint/new-cap -- TypeBox schema builders are functions, not constructors.
const optionalString = Type.Optional(Type.String());
// oxlint-disable-next-line eslint/new-cap -- TypeBox schema builders are functions, not constructors.
const screenChoice = Type.Union([Type.Literal('main'), Type.Number()]);
// oxlint-disable-next-line eslint/new-cap -- TypeBox schema builders are functions, not constructors.
const optionalScreen = Type.Optional(screenChoice);

function denied() {
  return {
    content: [{ type: 'text' as const, text: 'Permission denied' }],
    details: undefined,
    isError: true,
  };
}

function target(cwd: string, slug: string): string {
  const date = new Date().toISOString();
  const day = date.slice(0, DATE_END);
  const time = date.slice(TIME_START, TIME_END).replaceAll(':', '');
  const safeSlug = slug.replaceAll(/[^a-z0-9-]+/giu, '-').slice(0, SLUG_LIMIT) || 'capture';
  return join(
    cwd,
    '.pi',
    'desk',
    day,
    `${time}-${safeSlug}-${randomUUID().slice(0, UUID_LENGTH)}.png`,
  );
}

export async function readDeskSettings(cwd: string): Promise<Settings | undefined> {
  let text: string;
  try {
    text = await readFile(join(cwd, '.pi/hs-desk.json'), 'utf8');
  } catch (error) {
    if (isRecord(error) && error['code'] === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
  const value: unknown = JSON.parse(text);
  if (!isRecord(value)) {
    throw new Error('Invalid PiDesk project config');
  }
  return {
    allowScreenshots: value['allowScreenshots'] === true,
    allowClipboard: value['allowClipboard'] === true,
  };
}

export function installDesk(pi: ExtensionAPI, core: Core, settings: Settings): void {
  let capture: Promise<boolean> | undefined;
  let clipboard: Promise<boolean> | undefined;
  pi.on('session_start', () => {
    capture = undefined;
    clipboard = undefined;
  });
  function consent(ctx: ExtensionContext, kind: 'capture' | 'clipboard'): Promise<boolean> {
    async function ask(): Promise<boolean> {
      try {
        return (
          ctx.hasUI &&
          (await ctx.ui.confirm(
            kind === 'capture'
              ? 'Allow pi to capture your screen this session?'
              : 'Allow pi to read your clipboard this session?',
            'This permission lasts for this session.',
          ))
        );
      } catch {
        return false;
      }
    }
    if (kind === 'capture') {
      return (capture ??= ask());
    }
    return (clipboard ??= ask());
  }
  async function result(method: string, payload: unknown, timeout: number) {
    try {
      const value = await core.bridgeRpc<unknown>(method, payload, timeout);
      if (value === null || typeof value !== 'object') {
        throw new Error('Invalid bridge response');
      }
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(value) }],
        details: undefined,
        ...('error' in value && typeof value.error === 'string' ? { isError: true } : {}),
      };
    } catch {
      return {
        content: [{ type: 'text' as const, text: 'PiDesk bridge request failed or timed out' }],
        details: undefined,
        isError: true,
      };
    }
  }
  pi.registerTool({
    name: 'desk_screenshot_window',
    label: 'Capture window',
    description:
      'Capture the visible standard window of an application to a PNG; use sparingly. The read tool can open the returned image path.',
    parameters: Type.Object({ app: Type.String(), titleContains: optionalString }),
    // oxlint-disable-next-line eslint/max-params -- Pi supplies the context as the fifth argument.
    async execute(_id, args, _signal, _update, ctx) {
      if (!settings.allowScreenshots || !(await consent(ctx, 'capture'))) {
        return denied();
      }
      return result(
        'desk.screenshotWindow',
        { ...args, targetPath: target(ctx.cwd, args.app) },
        CAPTURE_TIMEOUT,
      );
    },
  });
  pi.registerTool({
    name: 'desk_screenshot_screen',
    label: 'Capture screen',
    description:
      'Capture the complete selected display to a PNG; use sparingly. The read tool can open the returned image path.',
    parameters: Type.Object({ screen: optionalScreen }),
    // oxlint-disable-next-line eslint/max-params -- Pi supplies the context as the fifth argument.
    async execute(_id, args, _signal, _update, ctx) {
      if (!settings.allowScreenshots || !(await consent(ctx, 'capture'))) {
        return denied();
      }
      return result(
        'desk.screenshotScreen',
        { ...args, targetPath: target(ctx.cwd, 'screen') },
        CAPTURE_TIMEOUT,
      );
    },
  });
  pi.registerTool({
    name: 'desk_ocr',
    label: 'Read screen text',
    description:
      'Recognize text from an existing project PNG or a visible application window; use sparingly.',
    parameters: Type.Object({
      app: optionalString,
      titleContains: optionalString,
      path: optionalString,
    }),
    // oxlint-disable-next-line eslint/max-params -- Pi supplies the context as the fifth argument.
    async execute(_id, args, _signal, _update, ctx) {
      if (!settings.allowScreenshots || !(await consent(ctx, 'capture'))) {
        return denied();
      }
      return result('desk.ocr', args, CAPTURE_TIMEOUT);
    },
  });
  pi.registerTool({
    name: 'desk_read_clipboard',
    label: 'Read clipboard',
    description: 'Read up to 20,000 characters of the current clipboard; use sparingly.',
    parameters: Type.Object({}),
    // oxlint-disable-next-line eslint/max-params -- Pi supplies the context as the fifth argument.
    async execute(_id, _args, _signal, _update, ctx) {
      if (!settings.allowClipboard || !(await consent(ctx, 'clipboard'))) {
        return denied();
      }
      return result('desk.clipboard', {}, SHORT_TIMEOUT);
    },
  });
  pi.registerTool({
    name: 'desk_ask_user',
    label: 'Ask user',
    description: 'Ask the user a question in a native text prompt.',
    parameters: Type.Object({ question: Type.String(), defaultAnswer: optionalString }),
    execute(_id, args) {
      return result('desk.ask', args, ASK_TIMEOUT);
    },
  });
  pi.registerTool({
    name: 'desk_notify',
    label: 'Notify user',
    description: 'Show a native macOS notification.',
    parameters: Type.Object({ title: Type.String(), body: optionalString }),
    execute(_id, args) {
      return result('desk.notify', args, SHORT_TIMEOUT);
    },
  });
}
