/* oxlint-disable eslint/require-await, typescript/require-await -- the fake UI and clipboard resolve without awaiting */
/* oxlint-disable typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- the harness wires a whole fake session; its return type is inferred and exported as `Harness` */
/* oxlint-disable typescript/promise-function-async -- test doubles are partial fakes of pi's API and return plain promises */
import { createFakePiCore } from '@devastion/pi-lib/testing';
import type { MarkdownTransformContext } from '@earendil-works/pi-coding-agent';

import { labelFences } from '../src/fences.ts';
import type { Deps } from '../src/index.ts';

type Transformer = (markdown: string, context: MarkdownTransformContext) => string;

export type Notice = { message: string; type: string | undefined };

export type HarnessOptions = {
  mode?: string;
  /** What `ui.select` returns, given the options. */
  choose?: (options: string[]) => string | undefined;
  copy?: (text: string) => Promise<void>;
  labelFences?: Deps['labelFences'];
};

export function textMessage(...texts: string[]): { role: 'assistant'; content: unknown[] } {
  return { role: 'assistant', content: texts.map((text) => ({ type: 'text', text })) };
}

export function entry(id: string, message: unknown): { type: 'message'; id: string; message: unknown } {
  return { type: 'message', id, message };
}

export function fenced(lang: string, code: string): string {
  return `\`\`\`${lang}\n${code}\n\`\`\``;
}

export function createHarness(options: HarnessOptions = {}) {
  let transformer: Transformer | undefined;
  const copied: string[] = [];
  const notices: Notice[] = [];
  const selects: string[][] = [];
  let branch: unknown[] = [];

  const core = createFakePiCore({
    api: {
      registerMarkdownTransformer: (fn: Transformer) => {
        transformer = fn;
      },
    },
  });

  const deps: Deps = {
    copyToClipboard:
      options.copy ??
      (async (text: string) => {
        copied.push(text);
      }),
    labelFences: options.labelFences ?? labelFences,
  };

  const ctx = {
    mode: options.mode ?? 'tui',
    sessionManager: { getBranch: () => branch },
    ui: {
      notify: (message: string, type?: string) => {
        notices.push({ message, type });
      },
      select: async (_title: string, opts: string[]) => {
        selects.push(opts);
        return options.choose?.(opts);
      },
    },
  };

  return {
    core,
    deps,
    ctx,
    copied,
    notices,
    selects,
    setBranch: (entries: unknown[]) => {
      branch = entries;
    },
    render: (markdown: string, extra: Partial<MarkdownTransformContext> = {}): string => {
      if (transformer === undefined) {
        throw new Error('no transformer registered');
      }
      return transformer(markdown, {
        messageType: 'assistant',
        isStreaming: false,
        availableWidth: 80,
        ...extra,
      });
    },
    emit: (name: string, event: unknown = {}) => core.emit(name, { type: name, ...(event as object) }, ctx),
    command: (args: string) => core.command('code', args, ctx),
  };
}

export type Harness = ReturnType<typeof createHarness>;
