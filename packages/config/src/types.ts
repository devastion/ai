import type { JsonObject } from './merge.ts';

// oxlint-disable-next-line typescript/no-empty-object-type -- filled in by module augmentation
export interface ExtensionConfigs {}

export type FirstPartyExtension = keyof ExtensionConfigs & string;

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

export type PiSettings = JsonObject;

export type PiKeybindings = { [action: string]: string | Array<string> };

export interface AgentOptions {
  extensions?: Array<ExtensionRef>;
  settings?: PiSettings;
  keybindings?: PiKeybindings;
  extensionSettings?: ExtensionSettings;
}

export interface AgentDefinition extends AgentOptions {
  name: string;
  configDir: `.${string}`;
}

export interface Config {
  scope: `@${string}`;
  defaults: AgentOptions & {
    extensions: Array<ExtensionRef>;
  };
  agents: Array<AgentDefinition>;
}

export interface ResolvedExtension {
  ref: string;
  packageName: string;
  firstParty: boolean;
  configName?: string;
}

export interface ResolvedAgent {
  name: string;
  configDir: string;
  xdgName: string;
  envAgentDir: string;
  extensions: Array<ResolvedExtension>;
  settings: PiSettings;
  keybindings: PiKeybindings;
  extensionSettings: { [configName: string]: JsonObject };
  extensionOverrides: { [configName: string]: JsonObject };
}
