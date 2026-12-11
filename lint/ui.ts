import { definePlugin, defineRule } from 'vite-plus/lint/plugins';
import type { ESTree } from 'vite-plus/lint/plugins';

const DIALOGS = new Set(['select', 'confirm', 'input', 'editor', 'custom']);

function propertyName(node: ESTree.MemberExpression): string | undefined {
  if (!node.computed && node.property.type === 'Identifier') {
    return node.property.name;
  }
  return node.property.type === 'Literal' &&
    typeof node.property.value === 'string'
    ? node.property.value
    : undefined;
}

function isUi(node: ESTree.Node): boolean {
  return (
    (node.type === 'Identifier' && node.name === 'ui') ||
    (node.type === 'MemberExpression' && propertyName(node) === 'ui')
  );
}

const noDirectDialogs = defineRule({
  meta: {
    messages: {
      directDialog:
        'Ask the user through the UI kit (createDialogs from @devastion/ui/dialogs) instead of ctx.ui.{{name}}.',
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        const name = propertyName(node);
        if (name !== undefined && DIALOGS.has(name) && isUi(node.object)) {
          context.report({ node, messageId: 'directDialog', data: { name } });
        }
      },
    };
  },
});

export default definePlugin({
  meta: { name: 'ui' },
  rules: {
    'no-direct-dialogs': noDirectDialogs,
  },
});
