import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'statusline';

export const schema = Type.Object({}, { additionalProperties: false });

declare module '@devastion/config' {
  interface ExtensionConfigs {
    statusline: Static<typeof schema>;
  }
}
