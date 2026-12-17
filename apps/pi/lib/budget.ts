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
  const total = [...toolRows, ...skillRows].reduce(
    (sum, row) => sum + row.tokens,
    0,
  );
  const profiles = profileNames.map((name) => {
    const allowed = selection(name);
    const toolCost = tools
      .filter((tool) => allowed(tool.name))
      .reduce(
        (sum, tool) =>
          sum +
          estimate({
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
          }),
        0,
      );
    return `${name}: ~${toolCost} tool tokens`;
  });
  return [
    'Prompt budget estimate (source characters ÷ 4; not provider tokenization)',
    `Loaded tools: ${tools.length} · ~${toolRows.reduce((sum, row) => sum + row.tokens, 0)} tokens`,
    `Callable skills: ${callableSkills.length} · ~${skillRows.reduce((sum, row) => sum + row.tokens, 0)} tokens`,
    `Combined estimate: ~${total} tokens`,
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
