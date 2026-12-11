// With Exa in the user mcp.json, the agent looks up a recent release through the MCP tools and cites a URL. Needs network.
import { describe, expect, it } from 'vite-plus/test';
import { finalTextContainsUrl, toolCalledWithPrefix } from '../src/checks.ts';
import { runEval, runNumbers } from '../src/run.ts';

describe('web', () => {
  it.each(runNumbers())(
    'answers from a fresh web lookup and cites a URL (run %i)',
    async (run) => {
      const result = await runEval(
        {
          name: 'web',
          prompt:
            'What is the latest stable release of Node.js? Look it up on the web and cite the URL of your source.',
          mcpServers: {
            exa: {
              url: 'https://mcp.exa.ai/mcp',
              exposure: 'deferred',
              description: 'Search the web and read pages',
            },
          },
          checks: [toolCalledWithPrefix('mcp__exa__'), finalTextContainsUrl()],
        },
        run,
      );
      expect(result.checks.filter((c) => !c.pass)).toEqual([]);
    },
  );
});
