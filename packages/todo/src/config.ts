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
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    todo: Static<typeof schema>;
  }
}
