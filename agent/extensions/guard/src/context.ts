/* oxlint-disable typescript/prefer-readonly-parameter-types -- mirrors pi's mutable UI and AbortSignal types */
/** The slice of pi's `ExtensionContext` that `guard` uses. */
export type GuardUi = {
  readonly select: (
    title: string,
    options: string[],
    opts?: { timeout?: number; signal?: AbortSignal },
  ) => Promise<string | undefined>;
  readonly notify: (message: string, type?: 'info' | 'warning' | 'error') => void;
  readonly setStatus: (key: string, text: string | undefined) => void;
};

export type GuardContext = {
  readonly cwd: string;
  readonly hasUI: boolean;
  readonly signal: AbortSignal | undefined;
  readonly ui: GuardUi;
  readonly isProjectTrusted: () => boolean;
};
