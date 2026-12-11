import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'banner';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        "Whether the banner replaces Pi's startup header (takes effect on /reload).",
    }),
    title: Type.String({
      default: '',
      description:
        "Text drawn in block letters; empty means the agent's name. Letters a-z, digits and '-' are drawn as blocks; any other character shows the whole title as plain text.",
    }),
    nerdFont: Type.Boolean({
      default: true,
      description:
        'Show Nerd Font icons before the details. Turn it off when the terminal font has no Nerd Font glyphs.',
    }),
    project: Type.Boolean({
      default: true,
      description: 'Show the working directory name and its git branch.',
    }),
    model: Type.Boolean({
      default: true,
      description:
        'Show the current model and thinking level, updated when either changes.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    banner: Static<typeof schema>;
  }
}
