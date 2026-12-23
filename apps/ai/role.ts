import { parse } from 'yaml';

const frontmatterPattern = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stringList(value: unknown): Array<string> {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/** A Role file split into its frontmatter fields and its body (the prompt). */
export interface Role {
  fields: Record<string, unknown>;
  tools: Array<string>;
  skills: Array<string>;
  body: string;
}

export function parseRole(text: string): Role {
  const match = frontmatterPattern.exec(text);
  const value: unknown = match ? parse(match[1] ?? '') : {};
  const fields = isRecord(value) ? value : {};
  return {
    fields,
    tools: stringList(fields['tools']),
    skills: stringList(fields['skills']),
    body: match ? text.slice(match[0].length) : text,
  };
}

/** pi prompts take `$@`; Claude commands and Codex prompts take `$ARGUMENTS`. */
export const withArguments = (prompt: string) =>
  prompt.replaceAll('$@', '$ARGUMENTS');
