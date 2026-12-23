import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { discoverResources } from '@devastion/resources/discovery';

import type { DomainDefinition } from '../../domains/registry.ts';
import { parseRole, convertArguments } from './role.ts';

// Tools that change files or run commands. A Role without them runs in
// Codex's read-only sandbox, since Codex has no per-agent tool allowlist.
const writingTools = new Set(['edit', 'write', 'bash']);

// Tools that reach the network. Codex's read-only sandbox has network access
// off, and an agent file cannot turn it on, so a Role with one of these keeps
// the session's sandbox instead.
const networkTools = new Set([
  'web_search',
  'web_fetch',
  'docs_fetch',
  'github',
]);

/** The network tools in `tools`, which Codex's read-only sandbox would block. */
export function findNetworkTools(tools: ReadonlyArray<string>): Array<string> {
  return tools.filter((tool) => networkTools.has(tool));
}

/** Whether `tools` holds one that changes files or runs commands. */
export function hasWritingTool(tools: ReadonlyArray<string>): boolean {
  return tools.some((tool) => writingTools.has(tool));
}

/**
 * A Role that names tools, none of which change files, run commands or reach
 * the network: Codex runs it in the read-only sandbox.
 */
export function isReadOnly(tools: ReadonlyArray<string>): boolean {
  return (
    tools.length > 0 &&
    !hasWritingTool(tools) &&
    findNetworkTools(tools).length === 0
  );
}

// JSON escapes are valid TOML basic-string escapes; TOML also bars DEL.
function quoteBasicString(value: string): string {
  return JSON.stringify(value).replaceAll('\u007F', String.raw`\u007f`);
}

// Control characters other than tab and newline, which TOML literals bar.
function hasControl(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 9 || (code > 10 && code < 32) || code === 127) {
      return true;
    }
  }
  return false;
}

// A multi-line literal string keeps a Markdown body readable, unless the
// body holds its delimiter or a control character it cannot carry.
function quoteMultiline(value: string): string {
  const literal =
    !value.includes("'''") && !value.endsWith("'") && !hasControl(value);
  return literal ? `'''\n${value}'''` : quoteBasicString(value);
}

/** The Codex agent TOML for a Role: body to `developer_instructions`. */
function renderCodexAgent(text: string): string {
  const { fields, tools, body } = parseRole(text);
  const lines: Array<string> = [];
  // A field the Role leaves out stays out, rather than becoming "undefined".
  for (const [field, key] of [
    ['name', 'name'],
    ['description', 'description'],
    ['effort', 'model_reasoning_effort'],
  ] as const) {
    const value = fields[field];
    if (value !== undefined && value !== null) {
      lines.push(`${key} = ${quoteBasicString(String(value))}`);
    }
  }
  if (isReadOnly(tools)) {
    lines.push('sandbox_mode = "read-only"');
  }
  const instructions = body.replace(/^(?:\r?\n)+/u, '');
  lines.push(`developer_instructions = ${quoteMultiline(instructions)}`);
  return `${lines.join('\n')}\n`;
}

/**
 * Writes loose Codex files to `<root>/dist/codex` for every Domain:
 * `agents/*.toml` for `~/.codex/agents` and `prompts/*.md` for
 * `~/.codex/prompts`.
 */
export function buildCodex(
  root: string,
  domains: ReadonlyArray<DomainDefinition>,
): string {
  const out = join(root, 'dist', 'codex');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const { kind, name, path } of discoverResources(root, domains)) {
    if (kind === 'agents') {
      mkdirSync(join(out, 'agents'), { recursive: true });
      const toml = renderCodexAgent(readFileSync(path, 'utf8'));
      writeFileSync(join(out, 'agents', `${name}.toml`), toml);
    } else if (kind === 'prompts') {
      mkdirSync(join(out, 'prompts'), { recursive: true });
      const prompt = convertArguments(readFileSync(path, 'utf8'));
      writeFileSync(join(out, 'prompts', `${name}.md`), prompt);
    }
  }
  return out;
}
