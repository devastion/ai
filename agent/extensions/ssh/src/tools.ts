/* oxlint-disable typescript/prefer-readonly-parameter-types -- pi's extension and tool types are mutable platform types; the built-in tool factories type `details` as any, and each remote tool returns the same shape as the definition it replaces */
import {
  createBashTool,
  createBashToolDefinition,
  createEditTool,
  createEditToolDefinition,
  createFindTool,
  createFindToolDefinition,
  createLsTool,
  createLsToolDefinition,
  createReadTool,
  createReadToolDefinition,
  createWriteTool,
  createWriteToolDefinition,
} from '@earendil-works/pi-coding-agent';
import type {
  AgentToolResult,
  AgentToolUpdateCallback,
  ExtensionAPI,
  ToolDefinition,
} from '@earendil-works/pi-coding-agent';
import type { Static, TSchema } from 'typebox';

import { createBashOps } from './ops/bash.ts';
import { createFindOps } from './ops/find.ts';
import { createLsOps } from './ops/ls.ts';
import { createReadOps } from './ops/read.ts';
import { createEditOps, createWriteOps } from './ops/write.ts';
import { protectTilde } from './paths.ts';
import { opsContext, remoteCwdMap } from './remote.ts';
import type { Remote } from './remote.ts';

export const BASH_GUIDELINE =
  'While connected over SSH, search with rg (or grep -rn if rg is missing) through bash; the grep tool is unavailable.';

/** Built-in tools that cannot work on a remote: grep runs the local rg, powershell is Windows-only. */
export const REMOVED_WHILE_REMOTE: readonly string[] = ['grep', 'powershell'];

type Call<P extends TSchema, D> = {
  readonly id: string;
  readonly params: Static<P>;
  readonly signal: AbortSignal | undefined;
  readonly onUpdate: AgentToolUpdateCallback<D> | undefined;
};

type RemoteExecute<P extends TSchema, D> = (
  remote: Remote,
  call: Call<P, D>,
) => Promise<AgentToolResult<D>>;

/** Keeps the built-in definition (schema, prompt text, renderers) and replaces only `execute`. */
function override<P extends TSchema, D, S>(
  definition: ToolDefinition<P, D, S>,
  getRemote: () => Remote | undefined,
  executeRemote: RemoteExecute<P, D>,
): ToolDefinition<P, D, S> {
  return {
    ...definition,
    // oxlint-disable-next-line max-params -- the execute signature is fixed by pi
    execute: async (id, params, signal, onUpdate, ctx) => {
      const remote = getRemote();
      const result =
        remote === undefined
          ? await definition.execute(id, params, signal, onUpdate, ctx)
          : await executeRemote(remote, { id, params, signal, onUpdate });
      return result;
    },
  };
}

type Getter = () => Remote | undefined;

function registerRead(pi: ExtensionAPI, getRemote: Getter): void {
  const definition = override(
    createReadToolDefinition(process.cwd()),
    getRemote,
    async (remote, call) => {
      const tool = createReadTool(remote.state.path, {
        operations: createReadOps(opsContext(remote, call.signal)),
      });
      const params = { ...call.params, path: protectTilde(call.params.path) };
      const result = await tool.execute(call.id, params, call.signal, call.onUpdate);
      return result;
    },
  );
  pi.registerTool(definition);
}

function registerWrite(pi: ExtensionAPI, getRemote: Getter): void {
  const definition = override(
    createWriteToolDefinition(process.cwd()),
    getRemote,
    async (remote, call) => {
      const tool = createWriteTool(remote.state.path, {
        operations: createWriteOps(opsContext(remote, call.signal)),
      });
      const params = { ...call.params, path: protectTilde(call.params.path) };
      const result = await tool.execute(call.id, params, call.signal, call.onUpdate);
      return result;
    },
  );
  pi.registerTool(definition);
}

function registerEdit(pi: ExtensionAPI, getRemote: Getter): void {
  const definition = override(
    createEditToolDefinition(process.cwd()),
    getRemote,
    async (remote, call) => {
      const tool = createEditTool(remote.state.path, {
        operations: createEditOps(opsContext(remote, call.signal)),
      });
      const params = { ...call.params, path: protectTilde(call.params.path) };
      const result = await tool.execute(call.id, params, call.signal, call.onUpdate);
      return result;
    },
  );
  pi.registerTool(definition);
}

function registerBash(pi: ExtensionAPI, getRemote: Getter): void {
  const definition = createBashToolDefinition(process.cwd());
  pi.registerTool({
    ...override(definition, getRemote, async (remote, call) => {
      const tool = createBashTool(remote.state.path, {
        operations: createBashOps(remote.transport, remoteCwdMap(remote)),
      });
      const result = await tool.execute(call.id, call.params, call.signal, call.onUpdate);
      return result;
    }),
    promptGuidelines: [...(definition.promptGuidelines ?? []), BASH_GUIDELINE],
  });
}

function withProtectedPath<T extends { path?: string | undefined }>(params: T): T {
  return params.path === undefined ? params : { ...params, path: protectTilde(params.path) };
}

function registerLs(pi: ExtensionAPI, getRemote: Getter): void {
  const definition = override(
    createLsToolDefinition(process.cwd()),
    getRemote,
    async (remote, call) => {
      const tool = createLsTool(remote.state.path, {
        operations: createLsOps(opsContext(remote, call.signal)),
      });
      const result = await tool.execute(
        call.id,
        withProtectedPath(call.params),
        call.signal,
        call.onUpdate,
      );
      return result;
    },
  );
  pi.registerTool(definition);
}

function registerFind(pi: ExtensionAPI, getRemote: Getter): void {
  const definition = override(
    createFindToolDefinition(process.cwd()),
    getRemote,
    async (remote, call) => {
      const tool = createFindTool(remote.state.path, {
        operations: createFindOps(opsContext(remote, call.signal)),
      });
      const result = await tool.execute(
        call.id,
        withProtectedPath(call.params),
        call.signal,
        call.onUpdate,
      );
      return result;
    },
  );
  pi.registerTool(definition);
}

/** Registers read, write, edit, bash, ls and find once. They check the connection on every call. */
export function registerSshTools(pi: ExtensionAPI, getRemote: Getter): void {
  registerRead(pi, getRemote);
  registerWrite(pi, getRemote);
  registerEdit(pi, getRemote);
  registerBash(pi, getRemote);
  registerLs(pi, getRemote);
  registerFind(pi, getRemote);
}
