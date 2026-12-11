import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'resources';

export const schema = Type.Object({}, { additionalProperties: false });

declare module '@devastion/config' {
  interface ExtensionConfigs {
    resources: Static<typeof schema>;
  }
}
