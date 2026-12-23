import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { discoverResources } from '@devastion/resources/discovery';

import type { DomainDefinition } from '../../domains/registry.ts';
import { parseRole, withArguments } from './role.ts';

// Tools that change files or run commands. A Role without them runs in
// Codex's read-only sandbox, since Codex has no per-agent tool allowlist.
const writingTools = new Set(['edit', 'write', 'bash']);

/** A Role that names tools, none of which change files or run commands. */
export const isReadOnly = (tools: ReadonlyArray<string>) =>
  tools.length > 0 && tools.every((tool) => !writingTools.has(tool));

// JSON escapes are valid TOML basic-string escapes; TOML also bars DEL.
const basicString = (value: string) =>
  JSON.stringify(value).replaceAll('\u007F', String.raw`\u007f`);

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
function multilineString(value: string): string {
  const literal =
    !value.includes("'''") && !value.endsWith("'") && !hasControl(value);
  return literal ? `'''\n${value}'''` : basicString(value);
}

/** The Codex agent TOML for a Role: body to `developer_instructions`. */
function codexAgent(text: string): string {
  const { fields, tools, body } = parseRole(text);
  const lines = [
    `name = ${basicString(String(fields['name']))}`,
    `description = ${basicString(String(fields['description']))}`,
  ];
  if (fields['effort'] !== undefined) {
    lines.push(
      `model_reasoning_effort = ${basicString(String(fields['effort']))}`,
    );
  }
  if (isReadOnly(tools)) {
    lines.push('sandbox_mode = "read-only"');
  }
  const instructions = body.replace(/^(?:\r?\n)+/u, '');
  lines.push(`developer_instructions = ${multilineString(instructions)}`);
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
      const toml = codexAgent(readFileSync(path, 'utf8'));
      writeFileSync(join(out, 'agents', `${name}.toml`), toml);
    } else if (kind === 'prompts') {
      mkdirSync(join(out, 'prompts'), { recursive: true });
      const prompt = withArguments(readFileSync(path, 'utf8'));
      writeFileSync(join(out, 'prompts', `${name}.md`), prompt);
    }
  }
  return out;
}
