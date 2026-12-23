import { globSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { isMap } from 'node:util/types';

import { discoverResources, entryPoint } from '@devastion/resources/discovery';
import { checkedResources } from '@devastion/resources/validation';
import {
  isAlias,
  isMap as isYamlMap,
  isNode,
  isScalar,
  LineCounter,
  parseDocument,
  visit,
} from 'yaml';

import type { DomainDefinition } from '../../domains/registry.ts';
import { describeError } from './error-message.ts';

type Report = (line: number, message: string) => void;

/** Extra checks for one resource kind, given its parsed frontmatter. */
type FrontmatterRule = (
  metadata: Map<unknown, unknown>,
  lineOf: (field: string) => number,
  report: Report,
) => void;

function lintFrontmatter(
  path: string,
  fields: ReadonlyArray<string>,
  rule?: FrontmatterRule,
): Array<{ line: number; message: string }> {
  const problems: Array<{ line: number; message: string }> = [];
  const report: Report = (line, message) => {
    problems.push({ line, message });
  };

  try {
    const lines = readFileSync(path, 'utf8')
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/);
    if (lines[0] !== '---') {
      report(1, 'Expected an opening frontmatter delimiter (---)');
      return problems;
    }
    const end = lines.indexOf('---', 1);
    if (end === -1) {
      report(1, 'Missing closing frontmatter delimiter (---)');
      return problems;
    }

    const lineCounter = new LineCounter();
    const doc = parseDocument(lines.slice(1, end).join('\n'), {
      lineCounter,
      prettyErrors: false,
    });
    if (doc.errors.length > 0) {
      for (const error of doc.errors) {
        report(lineCounter.linePos(error.pos[0]).line + 1, error.message);
      }
      return problems;
    }
    const metadata: unknown = isYamlMap(doc.contents)
      ? doc.toJS({ mapAsMap: true })
      : undefined;
    if (!isMap(metadata)) {
      report(1, 'Expected a YAML mapping in frontmatter');
      return problems;
    }

    visit(doc, {
      Map(_index, mapping) {
        const keys = new Set<unknown>();
        for (const { key } of mapping.items) {
          const resolved = isAlias(key) ? key.resolve(doc) : key;
          const value = isScalar(resolved) ? resolved.value : resolved;
          if (keys.has(value) && isNode(key)) {
            const line = lineCounter.linePos(key.range?.[0] ?? 0).line + 1;
            report(line, 'Map keys must be unique');
          }
          keys.add(value);
        }
      },
    });

    const lineOf = (field: string): number => {
      const node = doc.get(field, true);
      const offset = isNode(node) ? node.range?.[0] : undefined;
      return offset === undefined ? 1 : lineCounter.linePos(offset).line + 1;
    };
    for (const field of fields) {
      const value: unknown = metadata.get(field);
      if (typeof value !== 'string' || value.trim() === '') {
        report(lineOf(field), `Expected a nonblank string for ${field}`);
      }
    }
    rule?.(metadata, lineOf, report);
  } catch (error) {
    report(1, describeError(error));
  }
  return problems;
}

const rejectedRoleFields: Record<string, string> = {
  thinking: 'use effort',
  systemPromptMode: 'the body is the full system prompt',
  model: 'each machine and Harness chooses the model',
};

const roleFields = new Set([
  'name',
  'description',
  'tools',
  'skills',
  'effort',
]);
const efforts = new Set(['low', 'medium', 'high']);

// The tools a Role may name in the Agent (ADR 0002: copied, not imported).
// Re-sync from the Agent: the built-ins are `builtinTools` in
// extensions/subagents/roles.ts; the rest are the keys of each extension's
// exported `childTools` (extensions/web-search.ts, extensions/context.ts).
const agentTools = new Set([
  'read',
  'grep',
  'find',
  'ls',
  'edit',
  'write',
  'bash',
  'web_search',
  'web_fetch',
  'docs_fetch',
  'github',
  'context_search',
  'context_get',
]);

function isNameList(value: unknown): value is Array<string> {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === 'string' && item.trim() !== '')
  );
}

/** The Role rules: known fields only, and `effort`, `tools` and `skills` required. */
function checkRole(
  metadata: Map<unknown, unknown>,
  lineOf: (field: string) => number,
  report: Report,
): void {
  for (const key of metadata.keys()) {
    const field = String(key);
    if (Object.hasOwn(rejectedRoleFields, field)) {
      report(
        lineOf(field),
        `${field} is not a Role field; ${rejectedRoleFields[field]}`,
      );
    } else if (!roleFields.has(field)) {
      report(lineOf(field), `${field} is not a Role field`);
    }
  }
  const effort = metadata.get('effort');
  if (effort === undefined) {
    report(1, 'effort is required; use low, medium or high');
  } else if (!efforts.has(String(effort))) {
    report(lineOf('effort'), 'effort must be low, medium or high');
  }
  for (const field of ['tools', 'skills']) {
    const value: unknown = metadata.get(field);
    if (value === undefined) {
      report(1, `${field} is required as a YAML list of names`);
      continue;
    }
    if (!isNameList(value)) {
      report(
        lineOf(field),
        typeof value === 'string'
          ? `${field} must be a YAML list of names, not a comma-separated string`
          : `${field} must be a YAML list of names`,
      );
    } else if (field === 'tools') {
      for (const tool of value) {
        if (!agentTools.has(tool)) {
          report(
            lineOf(field),
            `Unknown tool ${tool}; use the Agent's tool names`,
          );
        }
      }
    }
  }
}

/** Lints frontmatter and validates resources and `requires` under `root`. */
export function checkResources(
  root: string,
  domains: ReadonlyArray<DomainDefinition>,
): Array<string> {
  const diagnostics: Array<string> = [];
  const lint = (
    path: string,
    fields: ReadonlyArray<string>,
    rule?: FrontmatterRule,
  ) => {
    for (const { line, message } of lintFrontmatter(path, fields, rule)) {
      diagnostics.push(`${relative(root, path)}:${line}: ${message}`);
    }
  };

  try {
    const resources = discoverResources(root, domains);
    for (const resource of resources) {
      lint(
        entryPoint(resource),
        resource.kind === 'prompts' ? ['description'] : ['name', 'description'],
        resource.kind === 'agents' ? checkRole : undefined,
      );
    }
    if (diagnostics.length === 0) {
      checkedResources(resources, domains);
    }
  } catch (error) {
    diagnostics.push(describeError(error));
  }

  const pattern = '.pi/skills/**/SKILL.md';
  for (const entry of globSync(pattern, { cwd: root, withFileTypes: true })) {
    if (entry.isFile()) {
      lint(resolve(root, entry.parentPath, entry.name), [
        'name',
        'description',
      ]);
    }
  }
  return diagnostics;
}
