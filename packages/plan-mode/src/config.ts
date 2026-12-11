// Options of @devastion/plan-mode: key "plan-mode" in the extensions config file. Imports TypeBox and types only, never
// Pi: the build loads this file to validate apps/agents/agent.config.ts and to generate extensions.schema.json.
import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'plan-mode';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether the /plan command and --plan flag are available (takes effect on /reload).',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    'plan-mode': Static<typeof schema>;
  }
}
