/*
 * Blocks other extensions append to tool results. Each is recognised by the exact shape its
 * producer writes: diagnostics (`<diagnostics checker="…" file="…" count="N">`), scoped-rules
 * (`<rules file="x.md" applies-to="…">`), output-filter (`[output-filter: removed N lines …]`) and
 * redact (`[REDACTED:kind]`). Everything here is pure and never throws.
 */

const DIAGNOSTICS_OPEN = /<diagnostics\b(?<attrs>(?:\s+[\w-]+="[^"]*")*)\s*\/?>/gu;
const DIAGNOSTICS_BLOCK =
  /<diagnostics\b(?:\s+[\w-]+="[^"]*")*\s*\/>|<diagnostics\b(?:\s+[\w-]+="[^"]*")*\s*>[\s\S]*?<\/diagnostics>/gu;
const RULES_OPEN = /<rules\s+file="(?<file>[^"\n]*)"/gu;
const RULES_BLOCK = /<rules\b(?:\s+[\w-]+="[^"]*")*\s*>[\s\S]*?<\/rules>/gu;
const FILTER_NOTE = /\[output-filter: removed (?<count>\d+) lines[^\n]*\]/gu;
const FILTER_LINE = /^[ \t]*\[output-filter: removed [^\n]*\][ \t]*$/gmu;
const REDACTED = /\[REDACTED:/gu;

function attribute(attrs: string, name: string): string | undefined {
  return new RegExp(String.raw`\s${name}="([^"]*)"`, 'u').exec(attrs)?.[1];
}

function diagnosticsTag(text: string): string | undefined {
  let count = 0;
  const statuses: string[] = [];
  for (const match of text.matchAll(DIAGNOSTICS_OPEN)) {
    const attrs = match.groups?.['attrs'] ?? '';
    const status = attribute(attrs, 'status');
    if (status !== undefined) {
      statuses.push(status);
    }
    count += Number(attribute(attrs, 'count') ?? 0);
  }
  if (count > 0) {
    return `⚠ ${String(count)} diagnostics`;
  }
  return statuses.length > 0 ? `diagnostics ${statuses[0] ?? ''}` : undefined;
}

function rulesTag(text: string): string | undefined {
  const names = [...text.matchAll(RULES_OPEN)].map((match) => {
    const file = (match.groups?.['file'] ?? '').split('/').at(-1) ?? '';
    return file.replace(/\.md$/u, '');
  });
  return names.length > 0 ? `rules: ${names.join(', ')}` : undefined;
}

function filterTag(text: string): string | undefined {
  let removed = 0;
  for (const match of text.matchAll(FILTER_NOTE)) {
    removed += Number(match.groups?.['count']);
  }
  return removed > 0 ? `filtered −${String(removed)}` : undefined;
}

function redactedTag(text: string): string | undefined {
  const count = [...text.matchAll(REDACTED)].length;
  return count > 0 ? `${String(count)} redacted` : undefined;
}

/** Short tags for the marker blocks in `text`, in a fixed order. Empty when there are none. */
export function extractMarkers(text: string): string[] {
  return [diagnosticsTag(text), rulesTag(text), filterTag(text), redactedTag(text)].filter(
    (tag): tag is string => tag !== undefined,
  );
}

/** `text` without the diagnostics and rules blocks and the output-filter note. */
export function stripMarkerBlocks(text: string): string {
  return text
    .replaceAll(DIAGNOSTICS_BLOCK, '')
    .replaceAll(RULES_BLOCK, '')
    .replaceAll(FILTER_LINE, '')
    .replaceAll(/\n{3,}/gu, '\n\n')
    .trimEnd();
}

/** The marker blocks themselves, as the producers wrote them, one after another. */
export function markerBlocks(text: string): string {
  return [
    ...text.matchAll(DIAGNOSTICS_BLOCK),
    ...text.matchAll(RULES_BLOCK),
    ...text.matchAll(FILTER_LINE),
  ]
    .map((match) => match[0].trim())
    .join('\n');
}
