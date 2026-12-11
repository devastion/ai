// Validates apps/agents/agent.config.ts and prints the resolved agents as JSON: each agent merged over the defaults,
// with its extensions' package names and complete extension settings. The only file that knows the config's path.
// Usage: node apps/agents/scripts/resolve-config.ts [--agent <name>]...
// Run with plain `node` (type stripping): workspace packages are linked, not copied, so their .ts is outside node_modules.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ConfigError,
  parseJson,
  resolveAgents,
  toJson,
} from '@devastion/config';
import type {
  JsonObject,
  ResolveContext,
  ResolvedAgent,
} from '@devastion/config';
import { IsObject } from 'typebox';
import type { TObject } from 'typebox';
import config from '../agent.config.ts';
import { parseArgs, ROOT, runMain, ScriptError } from './cli.ts';

export const PLUGINS_DIR = join(ROOT, 'packages/plugins');
/** The config file: the same path as the import above. */
export const CONFIG_FILE = join(import.meta.dirname, '../agent.config.ts');

export interface Resolved {
  scope: string;
  agents: Array<ResolvedAgent>;
}

export interface ExtensionModule {
  packageName: string;
  name: string;
  schema: TObject;
  /** The config module, as an absolute path. */
  configPath: string;
}

function pluginDependencies(): Array<string> {
  const pkg = parseJson(
    readFileSync(join(PLUGINS_DIR, 'package.json'), 'utf8'),
  );
  const deps =
    typeof pkg === 'object' && pkg !== null && !Array.isArray(pkg)
      ? pkg.dependencies
      : undefined;
  return typeof deps === 'object' && deps !== null && !Array.isArray(deps)
    ? Object.keys(deps)
    : [];
}

/** Each first-party extension's `src/config.ts` (`<package>/config`), resolved through the plugins package. */
export async function loadExtensionModules(
  scope: string,
): Promise<Map<string, ExtensionModule>> {
  const require = createRequire(join(PLUGINS_DIR, 'package.json'));
  const modules = new Map<string, ExtensionModule>();
  for (const packageName of pluginDependencies()) {
    if (!packageName.startsWith(`${scope}/`)) {
      continue;
    }
    let configPath: string;
    try {
      configPath = require.resolve(`${packageName}/config`);
    } catch {
      continue; // No "./config" export: resolveAgents reports it if an agent ships the extension.
    }
    const mod: unknown = await import(pathToFileURL(configPath).href);
    const shortName = packageName.slice(scope.length + 1);
    if (
      typeof mod !== 'object' ||
      mod === null ||
      !('name' in mod) ||
      !('schema' in mod) ||
      mod.name !== shortName ||
      !IsObject(mod.schema)
    ) {
      throw new ConfigError(
        packageName,
        `${configPath} must export name = "${shortName}" and schema (a TypeBox Type.Object)`,
      );
    }
    modules.set(shortName, {
      packageName,
      name: shortName,
      schema: mod.schema,
      configPath,
    });
  }
  return modules;
}

function scopeOf(raw: JsonObject | undefined): string {
  const scope = raw?.scope;
  if (typeof scope !== 'string') {
    throw new ConfigError('scope', 'must be an npm scope like "@name"');
  }
  return scope;
}

/** The resolved config; `only` filters the agents by name (each must exist). */
export async function loadAgents(
  only: ReadonlyArray<string> = [],
): Promise<Resolved> {
  const raw = toJson(config);
  const scope = scopeOf(
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? raw
      : undefined,
  );
  const modules = await loadExtensionModules(scope);
  const context: ResolveContext = {
    available: new Set(pluginDependencies()),
    schemas: new Map(
      [...modules.values()].map((mod) => [mod.name, mod.schema]),
    ),
  };
  const agents = resolveAgents(raw, context);
  for (const name of only) {
    if (!agents.some((agent) => agent.name === name)) {
      throw new ScriptError(
        `no agent named "${name}" in agent.config.ts (agents: ${agents.map((agent) => agent.name).join(', ')})`,
        2,
      );
    }
  }
  return {
    scope,
    agents:
      only.length === 0
        ? agents
        : agents.filter((agent) => only.includes(agent.name)),
  };
}

if (process.argv[1] === import.meta.filename) {
  runMain(async () => {
    const { values } = parseArgs(
      'usage: resolve-config.ts [--agent <name>]...',
      { options: { agent: { type: 'string', multiple: true, default: [] } } },
    );
    process.stdout.write(
      `${JSON.stringify(await loadAgents(values.agent), null, 2)}\n`,
    );
  });
}
