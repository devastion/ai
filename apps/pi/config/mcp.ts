import type { McpServerConfig } from '@earendil-works/pi-coding-agent';

const mcp: Record<string, McpServerConfig> = {
  context7: {
    url: 'https://mcp.context7.com/mcp',
    headers: { Authorization: 'Bearer ${CONTEXT7_API_KEY}' },
    description: 'Look up current library and framework documentation',
  },
  markitdown: {
    command: 'uvx',
    args: ['markitdown-mcp'],
    description: 'Convert documents such as PDF, DOCX and HTML to Markdown',
  },
};

export default mcp;
