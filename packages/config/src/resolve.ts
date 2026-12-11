import { Value } from 'typebox/value';
import type { TSchema } from 'typebox';
import { deepMerge, isJsonObject, toJson } from './merge.ts';
import type { JsonObject, JsonValue } from './merge.ts';
import { isRuntime, RUNTIMES } from './types.ts';
import type { ResolvedAgent, ResolvedExtension, Runtime } from './types.ts';

/** A config error; `field` is the path of the offending value, such as `agents[1].configDir`. */
export class ConfigError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(`${field}: ${message}`);
    this.name = 'ConfigError';
    this.field = field;
  }
}

export interface ResolveContext {
  /** Package names that are dependencies of the plugins package: the only extensions a build can ship. */
  available: ReadonlySet<string>;
  /** First-party extension config name → its options schema (`src/config.ts`). */
  schemas: ReadonlyMap<string, TSchema>;
}

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SCOPE = /^@[a-z0-9][a-z0-9._-]*$/;
const SCOPED = /^@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/;
const UNSCOPED = /^[a-z0-9][a-z0-9._-]*$/;
const ROOT_KEYS = ['scope', 'defaults', 'agents'];
const OPTION_KEYS = ['runtime', 'extensions', 'settings', 'extensionSettings'];
const AGENT_KEYS = ['name', 'configDir', ...OPTION_KEYS];

function show(value: JsonValue | undefined): string {
  return value === undefined ? 'nothing' : JSON.stringify(value);
}

function object(value: JsonValue | undefined, field: string): JsonObject {
  if (value === undefined) {
    return {};
  }
  if (!isJsonObject(value)) {
    throw new ConfigError(field, `must be an object, got ${show(value)}`);
  }
  return value;
}

function array(value: JsonValue | undefined, field: string): Array<JsonValue> {
  if (!Array.isArray(value)) {
    throw new ConfigError(field, `must be an array, got ${show(value)}`);
  }
  return value;
}

function checkKeys(
  value: JsonObject,
  allowed: ReadonlyArray<string>,
  field: string,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new ConfigError(
        `${field}.${key}`,
        `unknown option (allowed: ${allowed.join(', ')})`,
      );
    }
  }
}

function runtime(value: JsonValue | undefined, field: string): Runtime {
  if (!isRuntime(value)) {
    throw new ConfigError(
      field,
      `must be one of ${RUNTIMES.map((r) => `"${r}"`).join(', ')}, got ${show(value)}`,
    );
  }
  return value;
}

function resolveExtension(
  ref: JsonValue,
  scope: string,
  context: ResolveContext,
  field: string,
): ResolvedExtension {
  if (typeof ref !== 'string') {
    throw new ConfigError(field, `must be a string, got ${show(ref)}`);
  }
  let packageName: string;
  if (KEBAB.test(ref)) {
    packageName = `${scope}/${ref}`;
  } else if (SCOPED.test(ref)) {
    packageName = ref;
  } else if (ref.startsWith('npm:') && UNSCOPED.test(ref.slice(4))) {
    packageName = ref.slice(4);
  } else {
    throw new ConfigError(
      field,
      `${show(ref)} is not an extension reference: use a first-party short name ("hello-world"), a scoped package ("@scope/name") or "npm:<name>"`,
    );
  }
  if (!context.available.has(packageName)) {
    throw new ConfigError(
      field,
      `${packageName} is not a dependency of the plugins package (packages/plugins/package.json)`,
    );
  }
  if (!packageName.startsWith(`${scope}/`)) {
    return { ref, packageName, firstParty: false };
  }
  const configName = packageName.slice(scope.length + 1);
  if (!context.schemas.has(configName)) {
    throw new ConfigError(
      field,
      `${packageName} has no config schema: first-party extensions export "./config" (src/config.ts)`,
    );
  }
  return { ref, packageName, firstParty: true, configName };
}

/** The schema defaults with `layers` merged over them, checked against the schema. */
function extensionValue(
  schema: TSchema,
  layers: ReadonlyArray<JsonValue | undefined>,
  field: string,
): JsonObject {
  let value = toJson(Value.Default(schema, {}));
  for (const layer of layers) {
    value = deepMerge(value, layer);
  }
  if (!Value.Check(schema, value) || !isJsonObject(value)) {
    const [first] = Value.Errors(schema, value);
    const path = first?.instancePath
      ? first.instancePath.slice(1).replaceAll('/', '.')
      : '';
    throw new ConfigError(
      path ? `${field}.${path}` : field,
      first?.message ?? 'does not match the extension schema',
    );
  }
  return value;
}

interface Seen {
  names: Map<string, string>;
  configDirs: Map<string, string>;
  xdgNames: Map<string, string>;
}

function claim(
  map: Map<string, string>,
  key: string,
  at: string,
  field: string,
  what: string,
): void {
  const owner = map.get(key);
  if (owner !== undefined) {
    throw new ConfigError(
      field,
      `${what} "${key}" is already used by ${owner}`,
    );
  }
  map.set(key, at);
}

interface AgentIdentity {
  name: string;
  configDir: string;
  xdgName: string;
}

function identity(agent: JsonObject, at: string, seen: Seen): AgentIdentity {
  const { name, configDir } = agent;
  if (typeof name !== 'string' || !KEBAB.test(name)) {
    throw new ConfigError(
      `${at}.name`,
      `must be kebab-case, got ${show(name)}`,
    );
  }
  if (name === 'pi') {
    throw new ConfigError(`${at}.name`, '"pi" is upstream Pi\'s name');
  }
  claim(seen.names, name, at, `${at}.name`, 'the name');
  if (
    typeof configDir !== 'string' ||
    !/^\.[^/\\]+$/.test(configDir) ||
    configDir === '..'
  ) {
    throw new ConfigError(
      `${at}.configDir`,
      `must start with "." and contain no "/", got ${show(configDir)}`,
    );
  }
  if (configDir === '.pi') {
    throw new ConfigError(
      `${at}.configDir`,
      '".pi" is upstream Pi\'s config directory',
    );
  }
  claim(seen.configDirs, configDir, at, `${at}.configDir`, 'the config dir');
  const xdgName = configDir.slice(1);
  claim(seen.xdgNames, xdgName, at, `${at}.configDir`, 'the XDG name');
  return { name, configDir, xdgName };
}

/**
 * Validates a config (as JSON) and merges each agent over the defaults: `runtime` and `extensions` replace, `settings`
 * and `extensionSettings` deep-merge (arrays replace). Throws a {@link ConfigError} naming the field on the first problem.
 */
export function resolveAgents(
  config: JsonValue,
  context: ResolveContext,
): Array<ResolvedAgent> {
  const root = object(config, 'config');
  checkKeys(root, ROOT_KEYS, 'config');
  const { scope } = root;
  if (typeof scope !== 'string' || !SCOPE.test(scope)) {
    throw new ConfigError(
      'scope',
      `must be an npm scope like "@name", got ${show(scope)}`,
    );
  }
  const defaults = object(root.defaults, 'defaults');
  checkKeys(defaults, OPTION_KEYS, 'defaults');
  const defaultRuntime = runtime(defaults.runtime, 'defaults.runtime');
  const defaultRefs = array(defaults.extensions, 'defaults.extensions');
  defaultRefs.forEach((ref, i) =>
    resolveExtension(ref, scope, context, `defaults.extensions[${i}]`),
  );
  const defaultSettings = object(defaults.settings, 'defaults.settings');
  const defaultExtensionSettings = object(
    defaults.extensionSettings,
    'defaults.extensionSettings',
  );
  for (const [key, value] of Object.entries(defaultExtensionSettings)) {
    const field = `defaults.extensionSettings.${key}`;
    const schema = context.schemas.get(key);
    if (!schema) {
      throw new ConfigError(
        field,
        'not a first-party extension with a config schema',
      );
    }
    extensionValue(schema, [object(value, field)], field);
  }

  const agents = array(root.agents, 'agents');
  if (agents.length === 0) {
    throw new ConfigError('agents', 'must list at least one agent');
  }
  const seen: Seen = {
    names: new Map(),
    configDirs: new Map(),
    xdgNames: new Map(),
  };

  return agents.map((raw, index): ResolvedAgent => {
    const at = `agents[${index}]`;
    const agent = object(raw, at);
    checkKeys(agent, AGENT_KEYS, at);
    const { name, configDir, xdgName } = identity(agent, at, seen);

    const ownRefs = agent.extensions;
    const refsField =
      ownRefs === undefined ? 'defaults.extensions' : `${at}.extensions`;
    const refs =
      ownRefs === undefined ? defaultRefs : array(ownRefs, refsField);
    const extensions = refs.map((ref, i) =>
      resolveExtension(ref, scope, context, `${refsField}[${i}]`),
    );
    const packages = new Set<string>();
    extensions.forEach((extension, i) => {
      if (packages.has(extension.packageName)) {
        throw new ConfigError(
          `${refsField}[${i}]`,
          `${extension.packageName} is listed twice`,
        );
      }
      packages.add(extension.packageName);
    });

    const own = object(agent.extensionSettings, `${at}.extensionSettings`);
    const shipped = new Set(
      extensions.flatMap((extension) =>
        extension.configName === undefined ? [] : [extension.configName],
      ),
    );
    for (const key of Object.keys(own)) {
      if (!shipped.has(key)) {
        throw new ConfigError(
          `${at}.extensionSettings.${key}`,
          `${name} does not ship a first-party extension named "${key}"`,
        );
      }
    }
    const extensionSettings: ResolvedAgent['extensionSettings'] = {};
    const extensionOverrides: ResolvedAgent['extensionOverrides'] = {};
    for (const key of shipped) {
      const field = `${at}.extensionSettings.${key}`;
      const layers = [defaultExtensionSettings[key], object(own[key], field)];
      extensionSettings[key] = extensionValue(
        context.schemas.get(key)!,
        layers,
        field,
      );
      const override = layers.reduce<JsonValue>(
        (merged, layer) => deepMerge(merged, layer),
        {},
      );
      if (isJsonObject(override) && Object.keys(override).length > 0) {
        extensionOverrides[key] = override;
      }
    }

    const settings = deepMerge(
      defaultSettings,
      object(agent.settings, `${at}.settings`),
    );
    return {
      name,
      configDir,
      xdgName,
      envAgentDir: `${name.toUpperCase()}_CODING_AGENT_DIR`,
      runtime:
        agent.runtime === undefined
          ? defaultRuntime
          : runtime(agent.runtime, `${at}.runtime`),
      extensions,
      settings: isJsonObject(settings) ? settings : {},
      extensionSettings,
      extensionOverrides,
    };
  });
}
