import { stringify } from 'yaml';

export type Frontmatter = Readonly<Record<string, unknown>>;

export function renderFrontmatter(data: Frontmatter | undefined): string {
  if (data === undefined) {
    return '';
  }
  const defined: Record<string, unknown> = {};
  for (const key of Object.keys(data)) {
    if (data[key] !== undefined) {
      defined[key] = data[key];
    }
  }
  if (Object.keys(defined).length === 0) {
    return '';
  }
  return `---\n${stringify(defined, { lineWidth: 0 })}---\n`;
}
