import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'checkpoint';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether checkpoints are taken and offered (takes effect on /reload).',
    }),
    retentionDays: Type.Integer({
      minimum: 1,
      default: 14,
      description:
        'Checkpoint refs older than this many days are deleted at session start.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    checkpoint: Static<typeof schema>;
  }
}
