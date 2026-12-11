import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitepress';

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

export default defineConfig({
  title: site.agent.name,
  description: `Documentation of the ${site.agent.name} coding agent`,
  base: '/ai/',
  cleanUrls: true,
  lastUpdated: true,
  markdown: {
    config(md) {
      md.core.ruler.before('normalize', 'placeholders', (state) => {
        state.src = state.src.replaceAll(
          placeholder,
          (match) => placeholders.get(match) ?? match,
        );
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
        text: 'Guide',
        items: [
          { text: 'Getting started', link: '/guide/getting-started' },
          { text: 'Configuration', link: '/guide/configuration' },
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
      {
        text: 'Integrations',
        items: [{ text: 'PiPilot', link: '/integrations/pipilot' }],
      },
      {
        text: 'Development',
        items: [
          { text: 'Setup and build', link: '/development/' },
          { text: 'Build and scripts', link: '/development/build' },
          { text: 'Extension internals', link: '/development/internals' },
          { text: 'Packages', link: '/development/packages' },
          { text: 'Config library', link: '/development/config' },
          { text: 'UI kit', link: '/development/ui' },
          { text: 'Fork patches', link: '/development/fork-patches' },
          { text: 'Evals', link: '/development/evals' },
          { text: 'Skill evals', link: '/development/skill-evals' },
        ],
      },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/devastion/ai' }],
    search: { provider: 'local' },
  },
});
