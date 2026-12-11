import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface ParsedSkill {
  name: string;
  description: string;
  content: string;
}

const BLOCK_INDICATORS = new Set(['>', '|', '>-', '|-']);

const unquote = (value: string): string =>
  value
    .trim()
    .replaceAll(/^"+|"+$/g, '')
    .replaceAll(/^'+|'+$/g, '');

export function parseSkillMd(skillPath: string): ParsedSkill {
  const content = readFileSync(join(skillPath, 'SKILL.md'), 'utf8');
  const lines = content.split('\n');
  if (lines[0]?.trim() !== '---') {
    throw new Error('SKILL.md missing frontmatter (no opening ---)');
  }
  const endIndex = lines.findIndex(
    (line, index) => index > 0 && line.trim() === '---',
  );
  if (endIndex === -1) {
    throw new Error('SKILL.md missing frontmatter (no closing ---)');
  }
  let name = '';
  let description = '';
  const frontmatter = lines.slice(1, endIndex);
  let i = 0;
  while (i < frontmatter.length) {
    const line = frontmatter[i] ?? '';
    if (line.startsWith('name:')) {
      name = unquote(line.slice('name:'.length));
    } else if (line.startsWith('description:')) {
      const value = line.slice('description:'.length).trim();
      if (BLOCK_INDICATORS.has(value)) {
        const continuation: Array<string> = [];
        i += 1;
        while (
          i < frontmatter.length &&
          /^(?: {2}|\t)/.test(frontmatter[i] ?? '')
        ) {
          continuation.push((frontmatter[i] ?? '').trim());
          i += 1;
        }
        description = continuation.join(' ');
        continue;
      }
      description = unquote(value);
    }
    i += 1;
  }
  return { name, description, content };
}
