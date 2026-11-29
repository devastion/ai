/**
 * Theme tokens, mapped in one place. VERIFIED against @earendil-works/pi-coding-agent 1.7.0
 * (`theme-tokens.d.ts`): `accent`, `success`, `error`, `warning`, `muted` and `dim` all exist as
 * foreground tokens, so the map is the identity today. Remap here when a theme drops one.
 */
import type { ThemeColor } from '@earendil-works/pi-coding-agent';

export type Tone = 'accent' | 'success' | 'error' | 'warning' | 'muted' | 'dim';

const TOKENS: Readonly<Record<Tone, ThemeColor>> = {
  accent: 'accent',
  success: 'success',
  error: 'error',
  warning: 'warning',
  muted: 'muted',
  dim: 'dim',
};

/** The slice of pi's `Theme` that the footer uses. */
export type ThemeLike = { readonly fg: (color: ThemeColor, text: string) => string };

/** Paints `text` in `tone`; an undefined tone leaves the default colour. */
export type Painter = (tone: Tone | undefined, text: string) => string;

export function makePainter(theme: ThemeLike): Painter {
  return (tone, text) => (tone === undefined ? text : theme.fg(TOKENS[tone], text));
}
