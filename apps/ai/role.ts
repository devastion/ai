import { parse } from 'yaml';

const frontmatterPattern = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readStringList(value: unknown): Array<string> {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/** A Role file split into its frontmatter fields and its body (the prompt). */
export interface Role {
  readonly fields: Readonly<Record<string, unknown>>;
  readonly tools: ReadonlyArray<string>;
  readonly skills: ReadonlyArray<string>;
  readonly body: string;
}

/** Splits a Role file into its frontmatter, tool and skill lists, and body. */
export function parseRole(text: string): Role {
  const match = frontmatterPattern.exec(text);
  const value: unknown = match ? parse(match[1] ?? '') : {};
  const fields = isRecord(value) ? value : {};
  return {
    fields,
    tools: readStringList(fields['tools']),
    skills: readStringList(fields['skills']),
    body: match ? text.slice(match[0].length) : text,
  };
}

/** pi prompts take `$@`; Claude commands and Codex prompts take `$ARGUMENTS`. */
export function convertArguments(prompt: string): string {
  return prompt.replaceAll('$@', '$ARGUMENTS');
}
