// Oxlint rules for the code in packages/ (enabled in vite.config.ts): user directories come only from Pi's exported
// resolvers, and only @devastion/config reads extensions.json (extensions use defineExtensionConfig).
import { definePlugin, defineRule } from 'vite-plus/lint/plugins';
import type { ESTree } from 'vite-plus/lint/plugins';

/** Environment variables that name user directories; `HOME` only as a property of process.env. */
const DIR_VARIABLE = /^(USERPROFILE|XDG_\w*)$/;
const DIR_STRING = /^~\/|USERPROFILE|\bXDG_/;

function isProcessEnv(node: ESTree.Node | null): boolean {
  return (
    node?.type === 'MemberExpression' &&
    !node.computed &&
    node.object.type === 'Identifier' &&
    node.object.name === 'process' &&
    node.property.type === 'Identifier' &&
    node.property.name === 'env'
  );
}

/** The name of a static key (`a.b`, `{ b }`) or a string-literal key (`a['b']`). */
function keyName(key: ESTree.Node, computed: boolean): string | undefined {
  if (!computed && key.type === 'Identifier') {
    return key.name;
  }
  return key.type === 'Literal' && typeof key.value === 'string'
    ? key.value
    : undefined;
}

const noHomeDir = defineRule({
  meta: {
    messages: {
      homeDir:
        'Use the directory resolvers from @earendil-works/pi-coding-agent (getConfigDir, getDataDir, getStateDir, getCacheDir).',
    },
  },
  create(context) {
    // `import { homedir }` and `{ HOME }` hold two nodes at one position.
    const reported = new Set<number>();
    const report = (node: ESTree.Node): void => {
      if (!reported.has(node.start)) {
        reported.add(node.start);
        context.report({ node, messageId: 'homeDir' });
      }
    };
    return {
      Identifier(node) {
        if (node.name === 'homedir' || DIR_VARIABLE.test(node.name)) {
          report(node);
        }
      },
      MemberExpression(node) {
        if (
          isProcessEnv(node.object) &&
          keyName(node.property, node.computed) === 'HOME'
        ) {
          report(node);
        }
      },
      VariableDeclarator(node) {
        if (!isProcessEnv(node.init) || node.id.type !== 'ObjectPattern') {
          return;
        }
        for (const property of node.id.properties) {
          if (
            property.type === 'Property' &&
            keyName(property.key, property.computed) === 'HOME'
          ) {
            report(property);
          }
        }
      },
      Literal(node) {
        if (typeof node.value === 'string' && DIR_STRING.test(node.value)) {
          report(node);
        }
      },
      TemplateElement(node) {
        if (DIR_STRING.test(node.value.cooked ?? node.value.raw)) {
          report(node);
        }
      },
    };
  },
});

const noExtensionsJson = defineRule({
  meta: {
    messages: {
      extensionsJson:
        'Read extension options with defineExtensionConfig from @devastion/config/extension; only @devastion/config reads extensions.json.',
    },
  },
  create(context) {
    const check = (node: ESTree.Node, text: string): void => {
      if (text.includes('extensions.json')) {
        context.report({ node, messageId: 'extensionsJson' });
      }
    };
    return {
      Literal(node) {
        if (typeof node.value === 'string') {
          check(node, node.value);
        }
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
});

export default definePlugin({
  meta: { name: 'paths' },
  rules: {
    'no-home-dir': noHomeDir,
    'no-extensions-json': noExtensionsJson,
  },
});
