import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'todo';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether the todo tool, the widget and the plan:approved listener are active (takes effect on /reload).',
    }),
    display: Type.Union([Type.Literal('widget'), Type.Literal('overlay')], {
      default: 'overlay',
      description:
        'Where the list shows: widget (above the editor) or overlay (a side panel on the right, from 100 columns; alt+t switches it with the widget, ctrl+shift+j/k scroll it). Takes effect on /reload.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    todo: Static<typeof schema>;
  }
}
