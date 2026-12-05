import type { PiMcpConfig } from './types/mcp.ts';

export const mcp: PiMcpConfig = {
  $schema: 'https://pi.dev/schemas/mcp.schema.json',
  mcpServers: {
    context7: {
      type: 'http',
      url: 'https://mcp.context7.com/mcp',
      exposure: 'codemode',
      description: 'Search current library documentation and code examples.',
    },
  },
};
