import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from '@earendil-works/pi-coding-agent';

import { profileNames, selection } from './profiles.ts';

function estimate(value: unknown) {
  return Math.ceil(JSON.stringify(value).length / 4);
}

export function budgetReport(pi: ExtensionAPI, ctx: ExtensionCommandContext) {
  const options = ctx.getSystemPromptOptions();
  const tools = pi
    .getAllTools()
    .filter((tool) => (options.selectedTools ?? []).includes(tool.name));
  const skills = options.skills ?? [];
  const callableSkills = skills.filter(
    (skill) => !skill.disableModelInvocation,
  );
  const toolRows = tools
    .map((tool) => ({
      name: tool.name,
      tokens: estimate({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      }),
    }))
    .sort((a, b) => b.tokens - a.tokens);
  const skillRows = callableSkills
    .map((skill) => ({
      name: skill.name,
      tokens: estimate([skill.name, skill.description, skill.filePath]),
    }))
    .sort((a, b) => b.tokens - a.tokens);
  const sum = (rows: ReadonlyArray<{ tokens: number }>) =>
    rows.reduce((total, row) => total + row.tokens, 0);
  const toolTotal = sum(toolRows);
  const skillTotal = sum(skillRows);
  const systemPrompt = estimate(ctx.getSystemPrompt());
  const alwaysLoaded = (options.contextFiles ?? []).reduce(
    (total, file) => total + estimate(file.content),
    0,
  );
  const profiles = profileNames.map((name) => {
    const allowed = selection(name);
    const toolCost = sum(toolRows.filter((row) => allowed(row.name)));
    return `${name}: ~${toolCost} tool tokens`;
  });
  return [
    'Prompt budget estimate (source characters ÷ 4; not provider tokenization)',
    `Loaded tools: ${tools.length} · ~${toolTotal} tokens`,
    `Callable skills: ${callableSkills.length} · ~${skillTotal} tokens`,
    `System prompt: ~${systemPrompt} tokens (includes tool and skill text)`,
    `Always-loaded context files: ~${alwaysLoaded} tokens`,
    '',
    'Largest tools',
    ...toolRows.slice(0, 8).map((row) => `  ${row.name}: ~${row.tokens}`),
    '',
    'Largest skills',
    ...skillRows.slice(0, 8).map((row) => `  ${row.name}: ~${row.tokens}`),
    '',
    'Profile tool estimates (do not include skill filtering)',
    ...profiles,
  ].join('\n');
}
