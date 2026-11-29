import type { SubcommandItem } from '@devastion/pi-lib';

export const SUBCOMMANDS: readonly SubcommandItem[] = [
  { value: 'on', description: 'Start capturing (add --request to keep request payloads)' },
  { value: 'off', description: 'Stop capturing and drop the open buffer' },
  { value: 'status', description: 'Show capture state, count and disk use' },
  { value: 'last', description: 'Show the last capture and a cache diagnosis' },
  { value: 'path', description: 'Show the capture directory of this session' },
];

export const SECRET_NOTE =
  'redact only covers tool results, so capture files may contain secrets, and a later extension may still change the payload.';

export const USAGE = 'Usage: /debug-provider [on [--request]|off|status|last|path]';

export type Command =
  | { readonly kind: 'toggle' | 'on' | 'off'; readonly request: boolean }
  | { readonly kind: 'status' | 'last' | 'path' | 'usage' };

/** Parses the argument text of `/debug-provider`. */
export function parseCommand(argText: string): Command {
  const words = argText.split(/\s+/u).filter((word) => word !== '');
  const request = words.includes('--request');
  const [name = '', ...rest] = words;
  const allowed = name === 'on' ? ['--request'] : [];
  if (rest.some((word) => !allowed.includes(word))) {
    return { kind: 'usage' };
  }
  switch (name) {
    case '': {
      return { kind: 'toggle', request };
    }
    case 'on': {
      return { kind: 'on', request };
    }
    case 'off': {
      return { kind: 'off', request };
    }
    case 'status': {
      return { kind: 'status' };
    }
    case 'last': {
      return { kind: 'last' };
    }
    case 'path': {
      return { kind: 'path' };
    }
    default: {
      return { kind: 'usage' };
    }
  }
}
