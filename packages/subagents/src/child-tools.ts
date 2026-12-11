// The tools a Subagent may use. Tools a Subagent never gets, whatever its definition says: starting more Subagents
// would fan out without bound, and nobody is there to answer a question.
export const FORBIDDEN_TOOLS: ReadonlyArray<string> = ['subagent', 'question'];

/** Tool names whose presence lets a Subagent reach MCP tools (`tool_search`, or a direct `mcp__` name). */
function reachesMcp(tool: string): boolean {
  return tool === 'tool_search' || tool.startsWith('mcp__');
}

/**
 * The definition's tools that the Agent has, without the forbidden ones. A definition without a tool list gets every
 * tool of the Agent.
 */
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

/** Whether the Subagent keeps Pi's MCP support: only when its tool set can reach MCP tools. */
export function keepsMcp(
  requested: ReadonlyArray<string> | undefined,
  tools: ReadonlyArray<string>,
): boolean {
  return requested === undefined || tools.some(reachesMcp);
}
