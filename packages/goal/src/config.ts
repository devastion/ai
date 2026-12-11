import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'goal';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether /goal and the goal_complete and goal_blocked tools are registered (takes effect on /reload).',
    }),
    maxAutoTurns: Type.Integer({
      minimum: 1,
      default: 25,
      description: 'Automatic continuations before the goal pauses for review.',
    }),
    noProgressTurns: Type.Integer({
      minimum: 2,
      default: 3,
      description:
        'Consecutive identical replies without tool calls before the goal pauses.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    goal: Static<typeof schema>;
  }
}
