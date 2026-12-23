import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitepress';
import llmstxt from 'vitepress-plugin-llms';
import { withSidebar } from 'vitepress-sidebar';

export default defineConfig({
  ...withSidebar(
    {
      title: 'AI workspace',
      base: '/ai/',
      description:
        'A guide to the domains and skill evaluations in @devastion/ai.',
      themeConfig: {
        nav: [
          { text: 'Overview', link: '/' },
          { text: 'Getting started', link: '/getting-started' },
          { text: 'Domains', link: '/domains' },
        ],
        search: { provider: 'local' },
      },
    },
    {
      documentRootPath:
        relative(
          process.cwd(),
          fileURLToPath(new URL('../', import.meta.url)),
        ) || '.',
      useTitleFromFileHeading: true,
      hyphenToSpace: true,
      capitalizeFirst: true,
      useFolderTitleFromIndexFile: true,
      useFolderLinkFromIndexFile: true,
      manualSortFileNameByPriority: [
        'index.md',
        'getting-started.md',
        'repository.md',
        'domains.md',
        'catalog.md',
        'evals.md',
      ],
    },
  ),
  vite: { plugins: [llmstxt()] },
});
