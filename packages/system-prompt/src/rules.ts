import type { SystemPromptOptions } from './config.ts';

const RULES_SECTION = /<rules>\n([\s\S]*?)\n<\/rules>/;

export function extractRules(systemPrompt: string): Array<string> | undefined {
  const body = RULES_SECTION.exec(systemPrompt)?.[1];
  return body?.replace(/^- /, '').split('\n- ');
}

export function buildRules(
  rules: Array<string>,
  selectedTools: Array<string>,
  options: SystemPromptOptions,
): string {
  const dropped = new Set(
    options.dropRules.flatMap(({ rule, whenTools }) =>
      !whenTools || whenTools.some((tool) => selectedTools.includes(tool))
        ? [rule]
        : [],
    ),
  );
  const kept = [...rules, ...options.addRules].flatMap((rule) => {
    const trimmed = rule.trim();
    return trimmed && !dropped.has(trimmed) ? [trimmed] : [];
  });
  return [...new Set(kept)].map((rule) => `- ${rule}`).join('\n');
}
