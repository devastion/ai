import type { PiMcpConfig } from './types/mcp.ts';

export const mcp: PiMcpConfig = {
  $schema: 'https://pi.dev/schemas/mcp.schema.json',
  mcpServers: {
    context7: {
      type: 'http',
      url: 'https://mcp.context7.com/mcp',
      headers: { Authorization: `Bearer \${CONTEXT7_API_KEY}` },
      exposure: 'codemode',
      description: 'Search current library documentation and code examples.',
    },
  },
};
