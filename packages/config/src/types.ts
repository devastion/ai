import type { JsonObject, JsonValue } from './merge.ts';

/**
 * The configuration options of every first-party extension, keyed by its config name. Empty here: each extension adds
 * its own entry from its `src/config.ts`:
 *
 * ```ts
 * declare module '@devastion/config' {
 *   interface ExtensionConfigs {
 *     'hello-world': Static<typeof schema>;
 *   }
 * }
 * ```
 */
// oxlint-disable-next-line typescript/no-empty-object-type -- filled in by module augmentation
export interface ExtensionConfigs {}

/** `pi-bolt`: Pi-Bolt's ahead-of-time build. `pi`: a stock Bun build (`build-pi.sh --stable`). */
export type Runtime = 'pi' | 'pi-bolt';

export const RUNTIMES: ReadonlyArray<Runtime> = ['pi', 'pi-bolt'];

export function isRuntime(value: JsonValue | undefined): value is Runtime {
  return value === 'pi' || value === 'pi-bolt';
}

/** A first-party extension: the short name of `<scope>/<name>`. */
export type FirstPartyExtension = keyof ExtensionConfigs & string;

/** A third-party extension: a scoped npm name, or `npm:<name>` for an unscoped one. */
export type ThirdPartyExtension = `@${string}/${string}` | `npm:${string}`;

export type ExtensionRef = FirstPartyExtension | ThirdPartyExtension;

export type DeepPartial<T> =
  T extends ReadonlyArray<unknown>
    ? T
    : T extends object
      ? { [K in keyof T]?: DeepPartial<T[K]> }
      : T;

export type ExtensionSettings = {
  [K in FirstPartyExtension]?: DeepPartial<ExtensionConfigs[K]>;
};

/** Pi settings (`settings.json` keys) shipped as the binary's lowest-precedence defaults. */
export type PiSettings = JsonObject;

export interface AgentOptions {
  runtime?: Runtime;
  /** Replaces the default list: no merging. */
  extensions?: Array<ExtensionRef>;
  /** Deep-merged over the defaults; arrays replace. */
  settings?: PiSettings;
  /** Deep-merged over the defaults; arrays replace. */
  extensionSettings?: ExtensionSettings;
}

export interface AgentDefinition extends AgentOptions {
  /** Product and command name, kebab-case. */
  name: string;
  /** Config directory under the home directory, such as `.agent`. Its name without the dot is the XDG name. */
  configDir: `.${string}`;
}

export interface Config {
  /** npm scope of first-party extensions, such as `@devastion`. */
  scope: `@${string}`;
  defaults: AgentOptions & {
    runtime: Runtime;
    extensions: Array<ExtensionRef>;
  };
  agents: Array<AgentDefinition>;
}

export interface ResolvedExtension {
  /** As written in the config. */
  ref: string;
  packageName: string;
  firstParty: boolean;
  /** First-party only: the `extensions.json` key (the short name). */
  configName?: string;
}

export interface ResolvedAgent {
  name: string;
  configDir: string;
  xdgName: string;
  /** `<NAME>_CODING_AGENT_DIR`, as Pi derives it from the name. */
  envAgentDir: string;
  runtime: Runtime;
  extensions: Array<ResolvedExtension>;
  settings: PiSettings;
  /** Complete, validated settings of each shipped first-party extension (schema defaults included). */
  extensionSettings: { [configName: string]: JsonObject };
  /** Only the values the config sets (defaults merged with the agent's): the bundled `extensions.json`. */
  extensionOverrides: { [configName: string]: JsonObject };
}
