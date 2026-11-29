import { createFakePiCore } from '@devastion/pi-lib/testing';
/* oxlint-disable typescript/promise-function-async -- test doubles record into mutable collections, return pre-resolved promises and are partial fakes of pi's API */
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { vi } from 'vitest';

export type ExecReply = { stdout: string; stderr: string; code: number };
export type ExecScript = (args: readonly string[]) => ExecReply;

export type FooterFactory = (
  tui: { requestRender: () => void },
  theme: { fg: (color: string, text: string) => string },
  data: { getExtensionStatuses: () => ReadonlyMap<string, string> },
) => { render: (width: number) => readonly string[]; dispose?: () => void };

export type FakeUi = {
  footer: FooterFactory | undefined;
  footerSets: number;
  notifications: Array<{ message: string; type: string | undefined }>;
  statuses: Map<string, string | undefined>;
};

export type SessionOptions = {
  mode?: string;
  cwd?: string;
  branch?: unknown[];
  usage?: { tokens: number | null; contextWindow: number } | undefined;
  model?: { name: string; id: string; provider: string } | undefined;
};

export type FakePi = {
  api: ExtensionAPI;
  ui: FakeUi;
  exec: ReturnType<typeof vi.fn>;
  mcpServers: Array<{ name: string; config: { enabled?: boolean } }>;
  context: (options?: SessionOptions) => ExtensionContext;
  emit: (name: string, event: unknown, ctx: ExtensionContext) => Promise<void>;
  command: (name: string, args: string, ctx: ExtensionContext) => Promise<void>;
  /** Footer component built from the factory pi was given. */
  mountFooter: (statuses?: ReadonlyMap<string, string>) => {
    render: (width: number) => readonly string[];
    dispose?: () => void;
  };
};

function out(stdout: string): ExecReply {
  return { stdout, stderr: '', code: 0 };
}

const STATUS_REPLY = '# branch.oid abc\n# branch.head main\n# branch.ab +1 -0\n1 M. N... a b c d e f x\n';

/** A repository on `main`, one ahead, with one staged file and a 10/2 line diff. */
export function REPO_REPLY(args: readonly string[]): ExecReply {
  const sub = args.find((arg) => ['rev-parse', 'status', 'stash', 'diff'].includes(arg)) ?? '';
  const replies: Readonly<Record<string, string>> = {
    'rev-parse': '.git\n/repo\n',
    status: STATUS_REPLY,
    diff: '10\t2\ta.ts\n',
  };
  return out(replies[sub] ?? '');
}

export function createFakePi(script: ExecScript = REPO_REPLY): FakePi {
  const mcpServers: FakePi['mcpServers'] = [];
  const ui: FakeUi = { footer: undefined, footerSets: 0, notifications: [], statuses: new Map() };
  const exec = vi.fn<(command: string, args: string[]) => Promise<ExecReply>>((_command, args) =>
    Promise.resolve(script(args)),
  );
  const core = createFakePiCore({
    api: {
      exec,
      getThinkingLevel: (): string => 'high',
      getSessionName: (): string | undefined => 'auth-refactor',
      getSettings: (): object => ({}),
      getMcpServers: () => mcpServers,
    },
  });
  const fake: FakePi = {
    api: core.api,
    ui,
    exec,
    mcpServers,
    context: (options = {}) =>
      ({
        mode: options.mode ?? 'tui',
        cwd: options.cwd ?? '/repo',
        model: 'model' in options ? options.model : { name: 'claude-opus-5-5', id: 'opus', provider: 'anthropic' },
        sessionManager: { getBranch: () => options.branch ?? [] },
        getContextUsage: () => ('usage' in options ? options.usage : { tokens: 42_000, contextWindow: 200_000 }),
        ui: {
          setFooter: (factory: FooterFactory | undefined) => {
            ui.footer = factory;
            ui.footerSets += 1;
          },
          notify: (message: string, type?: string) => {
            ui.notifications.push({ message, type });
          },
          setStatus: (key: string, text: string | undefined) => {
            ui.statuses.set(key, text);
          },
        },
      }) as unknown as ExtensionContext,
    emit: async (name, event, ctx) => {
      await core.emit(name, event, ctx);
    },
    command: core.command,
    mountFooter: (statuses = new Map()) => {
      if (ui.footer === undefined) {
        throw new Error('no footer was set');
      }
      return ui.footer(
        {
          requestRender: () => {
            // The footer tests read render output directly.
          },
        },
        { fg: (_color, text) => text },
        { getExtensionStatuses: () => statuses },
      );
    },
  };
  return fake;
}
