// Oxlint rule for the code in packages/ (enabled in vite.config.ts): extensions ask the user only through the UI kit
// (@devastion/ui/dialogs), so every dialog looks and behaves the same and announces the User wait. The kit itself is
// exempt. notify, setStatus and setWidget stay allowed: the kit only supplies the text they show.
import { definePlugin, defineRule } from 'vite-plus/lint/plugins';
import type { ESTree } from 'vite-plus/lint/plugins';

/** Pi's dialog methods on `ctx.ui` that the kit wraps. */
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

/** `ui` itself, or `<anything>.ui`. */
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
