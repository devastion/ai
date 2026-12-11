export const FORBIDDEN_TOOLS: ReadonlyArray<string> = ['subagent', 'question'];

function reachesMcp(tool: string): boolean {
  return tool === 'tool_search' || tool.startsWith('mcp__');
}

export function childTools(
  requested: ReadonlyArray<string> | undefined,
  available: ReadonlyArray<string>,
): Array<string> {
  const allowed = new Set(available);
  const wanted = requested ?? available;
  return [...new Set(wanted)].filter(
    (tool) => allowed.has(tool) && !FORBIDDEN_TOOLS.includes(tool),
  );
}

export function keepsMcp(
  requested: ReadonlyArray<string> | undefined,
  tools: ReadonlyArray<string>,
): boolean {
  return requested === undefined || tools.some(reachesMcp);
}
