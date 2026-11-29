/** The part of pi's `ExtensionContext` that `warnUser` needs. */
export type WarnContext = {
  readonly hasUI: boolean;
  readonly ui: { readonly notify: (message: string, type: 'warning') => void };
};

/** Warnings go to the UI, or to stderr when there is none (print mode); stdout stays clean. */
export function warnUser(ctx: WarnContext, message: string): void {
  if (ctx.hasUI) {
    ctx.ui.notify(message, 'warning');
  } else {
    // oxlint-disable-next-line eslint/no-console -- no UI to notify, and a warning must not be lost
    console.error(message);
  }
}
