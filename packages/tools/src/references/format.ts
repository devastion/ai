import { relative } from 'node:path';
import type { ReferencesResult } from './parse.ts';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function shown(cwd: string, file: string): string {
  return relative(cwd, file) || file;
}

export function formatReferences(
  cwd: string,
  result: ReferencesResult,
  maxItems: number,
): string {
  const files = new Set(result.references.map((ref) => ref.file));
  const definition = result.definitions[0];
  const where =
    definition === undefined
      ? 'outside the project (no definition in its files)'
      : `${definition.kind} defined at ${shown(cwd, definition.file)}:${definition.line}`;
  const source =
    result.config === undefined
      ? `no tsconfig, ${plural(result.searched, 'file')} under the working directory`
      : `${shown(cwd, result.config)}, ${plural(result.searched, 'file')}`;
  const lines = [
    `references: ${result.symbol} (${where}): ${plural(result.references.length, 'reference')} in ${plural(files.size, 'file')} (searched ${source})`,
  ];
  for (const extra of result.definitions.slice(1)) {
    lines.push(
      `also defined: ${extra.kind} at ${shown(cwd, extra.file)}:${extra.line}`,
    );
  }
  let current = '';
  for (const ref of result.references.slice(0, maxItems)) {
    if (ref.file !== current) {
      current = ref.file;
      lines.push(shown(cwd, ref.file));
    }
    const marks = [
      ref.definition ? '[definition] ' : '',
      ref.import ? '[import] ' : '',
      ref.write && !ref.definition ? '[write] ' : '',
    ].join('');
    lines.push(`  L${ref.line}:${ref.column} ${marks}${ref.text}`);
  }
  if (result.references.length > maxItems) {
    lines.push(
      `[truncated: showing ${maxItems} of ${result.references.length} references]`,
    );
  }
  return lines.join('\n');
}
