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

function lintFrontmatter(
  path: string,
  fields: ReadonlyArray<string>,
): Array<{ line: number; message: string }> {
  const problems: Array<{ line: number; message: string }> = [];
  const report = (line: number, message: string): void => {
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

    for (const field of fields) {
      const value: unknown = metadata.get(field);
      if (typeof value !== 'string' || value.trim() === '') {
        const node = doc.get(field, true);
        const offset = isNode(node) ? node.range?.[0] : undefined;
        const line =
          offset === undefined ? 1 : lineCounter.linePos(offset).line + 1;
        report(line, `Expected a nonblank string for ${field}`);
      }
    }
  } catch (error) {
    report(1, error instanceof Error ? error.message : String(error));
  }
  return problems;
}

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Lints frontmatter and validates resources and `requires` under `root`. */
export function check(
  root: string,
  domains: ReadonlyArray<DomainDefinition>,
): Array<string> {
  const diagnostics: Array<string> = [];
  const lint = (path: string, fields: ReadonlyArray<string>) => {
    for (const { line, message } of lintFrontmatter(path, fields)) {
      diagnostics.push(`${relative(root, path)}:${line}: ${message}`);
    }
  };

  try {
    const resources = discoverResources(root, domains);
    for (const resource of resources) {
      lint(
        entryPoint(resource),
        resource.kind === 'prompts' ? ['description'] : ['name', 'description'],
      );
    }
    if (diagnostics.length === 0) {
      checkedResources(resources, domains);
    }
  } catch (error) {
    diagnostics.push(message(error));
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
