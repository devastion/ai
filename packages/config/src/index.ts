import type { Config } from './types.ts';

export type {
  AgentDefinition,
  AgentOptions,
  Config,
  DeepPartial,
  ExtensionConfigs,
  ExtensionRef,
  ExtensionSettings,
  FirstPartyExtension,
  PiKeybindings,
  PiSettings,
  ResolvedAgent,
  ResolvedExtension,
  ThirdPartyExtension,
} from './types.ts';
export {
  deepEqual,
  deepMerge,
  errorMessage,
  isJsonObject,
  parseJson,
  toJson,
} from './merge.ts';
export type { JsonObject, JsonPrimitive, JsonValue } from './merge.ts';
export { ConfigError, resolveAgents } from './resolve.ts';
export type { ResolveContext } from './resolve.ts';

export function defineConfig<const C extends Config>(config: C): C {
  return config;
}
