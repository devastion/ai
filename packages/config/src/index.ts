// Build-time entry: types, defineConfig and resolveAgents. Imports TypeBox only, never Pi, so build scripts can load it.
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
  PiSettings,
  ResolvedAgent,
  ResolvedExtension,
  Runtime,
  ThirdPartyExtension,
} from './types.ts';
export { isRuntime, RUNTIMES } from './types.ts';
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

/** Identity function: exists so `agent.config.ts` is type-checked against the extensions that exist. */
export function defineConfig<const C extends Config>(config: C): C {
  return config;
}
