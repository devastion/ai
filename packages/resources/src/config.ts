// Options of @devastion/resources: key "resources" in the extensions config file. It has none: leaving the extension out of
// an agent turns it off. Imports TypeBox and types only, never Pi: the build loads this file to validate
// apps/agents/agent.config.ts and to generate extensions.schema.json.
import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'resources';

export const schema = Type.Object({}, { additionalProperties: false });

declare module '@devastion/config' {
  interface ExtensionConfigs {
    resources: Static<typeof schema>;
  }
}
