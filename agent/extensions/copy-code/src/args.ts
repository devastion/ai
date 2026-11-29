export type CodeArgs =
  | { readonly kind: 'last' }
  | { readonly kind: 'list' }
  | { readonly kind: 'number'; readonly number: number }
  | { readonly kind: 'error'; readonly text: string };

const DIGITS = /^\d+$/v;

export function parseArgs(raw: string): CodeArgs {
  const text = raw.trim();
  if (text === '' || text === 'last') {
    return { kind: 'last' };
  }
  if (text === 'list') {
    return { kind: 'list' };
  }
  if (DIGITS.test(text)) {
    return { kind: 'number', number: Number(text) };
  }
  return { kind: 'error', text: `Not a block number: ${text}. Use /code, /code N or /code list.` };
}
