import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitepress';
import type { DefaultTheme } from 'vitepress';
import {
  groupIconMdPlugin,
  groupIconVitePlugin,
} from 'vitepress-plugin-group-icons';
import llmstxt from 'vitepress-plugin-llms';
import { withMermaid } from 'vitepress-plugin-mermaid';
import { tabsMarkdownPlugin } from 'vitepress-plugin-tabs';
import { generateSidebar } from 'vitepress-sidebar';

interface Site {
  agent: {
    name: string;
    configDir: string;
    xdgName: string;
    envAgentDir: string;
  };
  extensions: Array<string>;
}

function readSite(value: unknown): Site {
  if (
    typeof value === 'object' &&
    value !== null &&
    'agent' in value &&
    'extensions' in value
  ) {
    const { agent, extensions } = value;
    if (
      typeof agent === 'object' &&
      agent !== null &&
      'name' in agent &&
      'configDir' in agent &&
      'xdgName' in agent &&
      'envAgentDir' in agent
    ) {
      const { name, configDir, xdgName, envAgentDir } = agent;
      if (
        typeof name === 'string' &&
        typeof configDir === 'string' &&
        typeof xdgName === 'string' &&
        typeof envAgentDir === 'string' &&
        Array.isArray(extensions) &&
        extensions.every((item): item is string => typeof item === 'string')
      ) {
        return {
          agent: { name, configDir, xdgName, envAgentDir },
          extensions,
        };
      }
    }
  }
  throw new Error(
    '.vitepress/site.json is malformed: rerun scripts/gen-pages.ts',
  );
}

const parsed: unknown = JSON.parse(
  readFileSync(new URL('site.json', import.meta.url), 'utf8'),
);
const site = readSite(parsed);

const placeholders = new Map([
  ['%agent%', site.agent.name],
  ['%configDir%', site.agent.configDir],
  ['%xdgName%', site.agent.xdgName],
  ['%envAgentDir%', site.agent.envAgentDir],
]);
const placeholder = new RegExp([...placeholders.keys()].join('|'), 'g');

function fillPlaceholders(source: string): string {
  return source.replaceAll(
    placeholder,
    (match) => placeholders.get(match) ?? match,
  );
}

const placeholdersPlugin = {
  name: 'placeholders',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    return id.endsWith('.md') ? fillPlaceholders(code) : null;
  },
};

function sidebarSection(
  text: string,
  dir: string,
  pages: Array<string>,
): DefaultTheme.SidebarItem {
  const items = generateSidebar({
    documentRootPath: '.',
    scanStartPath: dir,
    resolvePath: `/${dir}/`,
    includeRootIndexFile: true,
    useTitleFromFrontmatter: true,
    frontmatterTitleFieldName: 'sidebarTitle',
    useTitleFromFileHeading: true,
    manualSortFileNameByPriority: pages.map((page) => `${page}.md`),
  });
  if (!Array.isArray(items)) {
    throw new TypeError(`vitepress-sidebar returned no items for ${dir}/`);
  }
  return {
    text,
    items: items.map((item) => ({
      ...item,
      link:
        item.link === 'index.md' ? `/${dir}/` : `/${dir}/${item.link ?? ''}`,
    })),
  };
}

const guide = sidebarSection('Guide', 'guide', [
  'getting-started',
  'configuration',
]);

export default withMermaid(
  defineConfig({
    title: site.agent.name,
    description: `Documentation of the ${site.agent.name} coding agent`,
    base: '/ai/',
    cleanUrls: true,
    lastUpdated: true,
    vite: {
      plugins: [placeholdersPlugin, groupIconVitePlugin(), llmstxt()],
    },
    markdown: {
      config(md) {
        md.use(groupIconMdPlugin);
        md.use(tabsMarkdownPlugin);
        md.core.ruler.before('normalize', 'placeholders', (state) => {
          state.src = fillPlaceholders(state.src);
        });
      },
    },
    themeConfig: {
      nav: [
        { text: 'Guide', link: '/guide/getting-started' },
        { text: 'Extensions', link: `/extensions/${site.extensions[0]}` },
        { text: 'Development', link: '/development/' },
      ],
      sidebar: [
        {
          ...guide,
          items: [
            ...(guide.items ?? []),
            { text: 'Glossary', link: '/glossary' },
          ],
        },
        {
          text: 'Extensions',
          items: site.extensions.map((name) => ({
            text: name,
            link: `/extensions/${name}`,
          })),
        },
        sidebarSection('Integrations', 'integrations', ['pipilot']),
        sidebarSection('Development', 'development', [
          'index',
          'build',
          'internals',
          'packages',
          'config',
          'ui',
          'fork-patches',
          'evals',
          'skill-evals',
        ]),
      ],
      socialLinks: [
        { icon: 'github', link: 'https://github.com/devastion/ai' },
      ],
      search: { provider: 'local' },
    },
  }),
);
