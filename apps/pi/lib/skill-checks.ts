import { lstatSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import {
  qualityCases,
  repositorySkills,
  triggerCases,
} from '@devastion/evals/fixtures';
import { isRecord, readJsonObject } from '@devastion/shared/json';
import { parseFrontmatter } from '@earendil-works/pi-coding-agent';

import { readDocument } from './document.ts';
import { isPathWithin } from './path.ts';
import { displayLabel } from './ui/index.ts';

function provenance(dir: string) {
  const source = readJsonObject(join(dir, 'source.json'), 65_536);
  if (source.state === 'missing') {
    return 'local';
  }
  if (source.state === 'read') {
    const { sources, adaptation } = source.value;
    if (
      typeof adaptation === 'string' &&
      adaptation.trim() &&
      Array.isArray(sources) &&
      sources.length &&
      sources.every(
        (item: unknown) =>
          isRecord(item) &&
          typeof item.url === 'string' &&
          item.url.startsWith('https://') &&
          typeof item.commit === 'string' &&
          /^[a-f0-9]{40}$/.test(item.commit) &&
          typeof item.path === 'string' &&
          item.path.trim() &&
          typeof item.license === 'string' &&
          item.license.trim(),
      )
    ) {
      return `${sources.length} pinned source(s)`;
    }
  }
  return 'invalid source.json (check URL, path, revision, license and adaptation)';
}

export function inspectSkills(
  loaded: Set<string>,
  tools: Set<string>,
  skills = repositorySkills(),
) {
  const lines = [
    `Repository skills (${skills.length}). Local means no source.json. Checks are static.`,
  ];
  const descriptions = new Map<string, Set<string>>();
  for (const skill of skills) {
    const { dir, name } = skill;
    try {
      const files = new Set<string>();
      const warnings: Array<string> = [];
      let scripts = 0;
      for (const entry of readdirSync(dir, {
        recursive: true,
        withFileTypes: true,
      })) {
        const path = join(entry.parentPath, entry.name);
        const rel = relative(dir, path);
        if (entry.isDirectory()) {
          continue;
        }
        if (!entry.isFile()) {
          warnings.push(`unexpected file type ${rel}`);
          continue;
        }
        files.add(rel);
        if (rel.startsWith('scripts/')) {
          scripts++;
        } else if (
          lstatSync(path).mode & 0o111 ||
          /\.(?:sh|py|js|ts|exe|bat|rb|mjs)$/i.test(rel)
        ) {
          warnings.push(`unexpected executable ${rel}`);
        }
      }
      const raw = readDocument(dir, 'SKILL.md');
      const { frontmatter } = parseFrontmatter(raw);
      if (frontmatter.name !== name) {
        warnings.push('name differs from directory');
      }
      const desc =
        typeof frontmatter.description === 'string'
          ? frontmatter.description.trim()
          : '';
      if (!desc || desc.length > 320) {
        warnings.push('missing or long description');
      }
      const words = new Set(desc.toLowerCase().match(/[a-z0-9-]+/g));
      for (const [other, previous] of descriptions) {
        if (
          words.size &&
          words.intersection(previous).size >=
            0.7 * Math.max(words.size, previous.size)
        ) {
          warnings.push(`description overlaps ${other}`);
        }
      }
      descriptions.set(name, words);
      const declared = frontmatter['allowed-tools'];
      if (typeof declared === 'string' || Array.isArray(declared)) {
        const required = Array.isArray(declared)
          ? declared
          : declared.replaceAll(/\([^)]*\)/g, '').split(/[\s,]+/);
        for (const tool of required) {
          if (typeof tool === 'string' && tool && !tools.has(tool)) {
            warnings.push(`unavailable declared tool ${tool}`);
          }
        }
      }
      let refs = 0;
      for (const file of files) {
        if (file.startsWith('references/')) {
          refs++;
        }
        if (
          file !== 'SKILL.md' &&
          !(file.startsWith('references/') && file.endsWith('.md'))
        ) {
          continue;
        }
        const body = file === 'SKILL.md' ? raw : readDocument(dir, file);
        for (const match of body.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
          const href = match[1] ?? '';
          if (/^(?:https?:|mailto:)/i.test(href)) {
            continue;
          }
          const target = resolve(dir, file, '..', href);
          if (!isPathWithin(dir, target) || !files.has(relative(dir, target))) {
            warnings.push(`broken reference ${href}`);
          }
        }
      }
      let fixtures;
      try {
        if (
          !files.has('evals/evals.json') ||
          !files.has('evals/triggers.json')
        ) {
          throw new Error('Missing fixture');
        }
        fixtures = `${qualityCases(skill).length} quality · ${triggerCases(skill, true).length} triggers`;
      } catch {
        fixtures = 'missing or invalid fixtures';
      }
      if (!loaded.has(name)) {
        warnings.push('name absent from active skills');
      }
      if (/CLAUDE_PLUGIN_ROOT|\.claude\//.test(raw)) {
        warnings.push('check Claude-specific paths');
      }
      lines.push(
        `${name} · ${skill.owner ?? 'local'} · ${fixtures} · ${refs} references · ${scripts} scripts · ${desc.length} description chars · ${provenance(dir)}`,
        ...warnings.map((w) => `  ${w}`),
      );
    } catch {
      lines.push(`${name} · cannot read skill or parse frontmatter`);
    }
  }
  return lines.map((line) => displayLabel(line)).join('\n');
}
