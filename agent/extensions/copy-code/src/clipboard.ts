import { describeError } from '@devastion/pi-lib';

export type ClipboardDeps = {
  readonly copyToClipboard: (text: string) => Promise<void>;
};

export type CopyResult = { readonly ok: true } | { readonly ok: false; readonly reason: string };

export async function copy(text: string, deps: ClipboardDeps): Promise<CopyResult> {
  try {
    await deps.copyToClipboard(text);
    return { ok: true };
  } catch (error: unknown) {
    return { ok: false, reason: describeError(error) };
  }
}
