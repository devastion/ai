import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  watch,
} from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import {
  CONFIG_DIR_NAME,
  getConfigDir,
  getPackageDir,
} from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { Value } from 'typebox/value';
import type { Static, TObject } from 'typebox';
import { locateJsonError } from './json-error.ts';
import {
  deepEqual,
  deepMerge,
  errorMessage,
  isJsonObject,
  parseJson,
  toJson,
} from './merge.ts';
import type { JsonObject, JsonValue } from './merge.ts';

export type Layer = 'default' | 'bundled' | 'user' | 'project';
type FileLayer = Exclude<Layer, 'default'>;

export interface ExtensionConfig<T> {
  get(): T;
  onChange(listener: (next: T, prev: T) => void): () => void;
  sources(): Record<string, Layer>;
  files(): Partial<Record<FileLayer, string>>;
}

const FILE = 'extensions.json';
const SCHEMA_FILE = 'extensions.schema.json';
const FILE_LAYERS: ReadonlyArray<FileLayer> = ['bundled', 'user', 'project'];
const DEBOUNCE_MS = 200;
const POLL_MS = 1000;

interface Entry {
  name: string;
  schema: TObject;
  value: JsonObject;
  sources: Record<string, Layer>;
  lastValid: Partial<Record<FileLayer, JsonValue>>;
  changed: (next: JsonObject, prev: JsonObject) => void;
  mergeProject?: (part: JsonValue, below: JsonObject) => JsonValue;
}

interface LayerFile {
  path: string;
  data: JsonObject | undefined;
}

const entries = new Map<string, Entry>();
const lastParsed = new Map<string, JsonObject>();
const warned = new Set<string>();
const pending: Array<string> = [];
const hookedApis = new WeakSet<ExtensionAPI>();
let context: ExtensionContext | undefined;
let watchers: Array<FSWatcher> = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let poller: ReturnType<typeof setInterval> | undefined;

function warn(message: string): void {
  if (warned.has(message)) {
    return;
  }
  warned.add(message);
  if (!context) {
    pending.push(message);
  } else if (context.hasUI) {
    context.ui.notify(message, 'warning');
  } else {
    process.stderr.write(`warning: ${message}\n`);
  }
}

function layerPaths(): Partial<Record<FileLayer, string>> {
  const paths: Partial<Record<FileLayer, string>> = {
    bundled: join(getPackageDir(), 'defaults', FILE),
    user: join(getConfigDir(), FILE),
  };
  if (context?.isProjectTrusted()) {
    paths.project = join(context.cwd, CONFIG_DIR_NAME, FILE);
  }
  return paths;
}

function readLayer(path: string): LayerFile {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    lastParsed.delete(path);
    return { path, data: undefined };
  }
  if (text.trim() === '') {
    lastParsed.delete(path);
    return { path, data: undefined };
  }
  let parsed: JsonValue;
  try {
    parsed = parseJson(text);
  } catch (error) {
    const where = locateJsonError(text);
    const keep = lastParsed.has(path)
      ? 'keeping its last valid content'
      : 'ignoring this file';
    warn(
      `${path}: invalid JSON at line ${where.line}, column ${where.column} (${errorMessage(error)}); ${keep}`,
    );
    return { path, data: lastParsed.get(path) };
  }
  if (!isJsonObject(parsed)) {
    warn(`${path}: must contain a JSON object; ignoring this file`);
    return { path, data: undefined };
  }
  lastParsed.set(path, parsed);
  return { path, data: parsed };
}

function valueAt(value: JsonValue, key: string): JsonValue | undefined {
  return isJsonObject(value) ? value[key] : undefined;
}

function sameValue(
  a: JsonValue | undefined,
  b: JsonValue | undefined,
): boolean {
  return a === undefined || b === undefined ? a === b : deepEqual(a, b);
}

function contains(result: JsonValue | undefined, wanted: JsonValue): boolean {
  if (isJsonObject(wanted)) {
    return (
      isJsonObject(result) &&
      Object.entries(wanted).every(([key, item]) => contains(result[key], item))
    );
  }
  if (Array.isArray(wanted)) {
    return (
      Array.isArray(result) &&
      wanted.every((item) => result.some((kept) => deepEqual(kept, item)))
    );
  }
  return sameValue(result, wanted);
}

function jsonPath(name: string, instancePath: string): string {
  return [name, ...instancePath.split('/').filter(Boolean)].join('.');
}

function compute(
  entry: Entry,
  layers: Partial<Record<FileLayer, LayerFile>>,
  notify: boolean,
): void {
  let value = toJson(Value.Default(entry.schema, {}));
  const sources: Record<string, Layer> = {};
  for (const key of Object.keys(isJsonObject(value) ? value : {})) {
    sources[key] = 'default';
  }
  const apply = (
    layer: FileLayer,
    part: JsonValue,
    rewritten = false,
  ): boolean => {
    const candidate = deepMerge(value, part);
    if (!Value.Check(entry.schema, candidate)) {
      return false;
    }
    const below = value;
    value = candidate;
    for (const key of Object.keys(isJsonObject(part) ? part : {})) {
      if (
        !rewritten ||
        !sameValue(valueAt(below, key), valueAt(candidate, key))
      ) {
        sources[key] = layer;
      }
    }
    return true;
  };
  for (const layer of FILE_LAYERS) {
    const raw = layers[layer]?.data?.[entry.name];
    const part =
      raw !== undefined &&
      layer === 'project' &&
      entry.mergeProject &&
      isJsonObject(value)
        ? entry.mergeProject(raw, structuredClone(value))
        : raw;
    if (part === undefined) {
      delete entry.lastValid[layer];
      continue;
    }
    const below = value;
    if (apply(layer, part, part !== raw)) {
      entry.lastValid[layer] = raw;
      if (part !== raw && isJsonObject(raw)) {
        const invalid = new Set<string>();
        for (const error of Value.Errors(entry.schema, deepMerge(below, raw))) {
          invalid.add(error.instancePath.split('/')[1] ?? '');
          warn(
            `${layers[layer]?.path}: ${jsonPath(entry.name, error.instancePath)}: ${error.message}; ignoring this value`,
          );
        }
        for (const [key, wanted] of Object.entries(raw)) {
          if (!invalid.has(key) && !contains(valueAt(value, key), wanted)) {
            warn(
              `${layers[layer]?.path}: ${jsonPath(entry.name, `/${key}`)}: a project file cannot set this value in full; ignoring the parts it would loosen or replace`,
            );
          }
        }
      }
      continue;
    }
    const previous = entry.lastValid[layer];
    const keep =
      previous === undefined ? 'ignoring it' : 'using its last valid value';
    for (const error of Value.Errors(entry.schema, deepMerge(value, part))) {
      warn(
        `${layers[layer]?.path}: ${jsonPath(entry.name, error.instancePath)}: ${error.message}; ${keep}`,
      );
    }
    if (previous !== undefined) {
      const remerged =
        layer === 'project' && entry.mergeProject && isJsonObject(value)
          ? entry.mergeProject(previous, structuredClone(value))
          : previous;
      apply(layer, remerged, remerged !== previous);
    }
  }
  if (!isJsonObject(value)) {
    return;
  }
  const prev = entry.value;
  entry.value = value;
  entry.sources = sources;
  if (notify && !deepEqual(prev, value)) {
    try {
      entry.changed(structuredClone(value), prev);
    } catch (error) {
      warn(`${entry.name}: onChange listener failed: ${errorMessage(error)}`);
    }
  }
}

function readAll(): Partial<Record<FileLayer, LayerFile>> {
  const paths = layerPaths();
  const layers: Partial<Record<FileLayer, LayerFile>> = {};
  for (const layer of FILE_LAYERS) {
    const path = paths[layer];
    if (path !== undefined) {
      layers[layer] = readLayer(path);
    }
  }
  return layers;
}

function reload(notify: boolean): void {
  const layers = readAll();
  for (const file of Object.values(layers)) {
    for (const key of Object.keys(file.data ?? {})) {
      if (key !== '$schema' && !entries.has(key)) {
        warn(
          `${file.path}: unknown key "${key}" (no extension of that name is loaded)`,
        );
      }
    }
  }
  for (const entry of entries.values()) {
    compute(entry, layers, notify);
  }
}

function schedule(): void {
  if (timer) {
    clearTimeout(timer);
  }
  timer = setTimeout(() => {
    timer = undefined;
    if (context) {
      reload(true);
    }
  }, DEBOUNCE_MS);
  timer.unref?.();
}

function watchedDirs(): Array<string> {
  const paths = layerPaths();
  const dirs: Array<string> = [];
  for (const path of [paths.user, paths.project]) {
    if (path !== undefined) {
      dirs.push(dirname(path));
    }
  }
  return dirs;
}

function closeWatchers(): void {
  for (const watcher of watchers) {
    watcher.close();
  }
  watchers = [];
}

function stopWatching(): void {
  closeWatchers();
  if (poller) {
    clearInterval(poller);
  }
  poller = undefined;
  if (timer) {
    clearTimeout(timer);
  }
  timer = undefined;
}

function stamp(): string {
  return watchedDirs()
    .map((dir) => {
      try {
        const stat = statSync(join(dir, FILE));
        return `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
      } catch {
        return '-';
      }
    })
    .join('|');
}

function startPolling(): void {
  closeWatchers();
  if (poller) {
    return;
  }
  let last = stamp();
  poller = setInterval(() => {
    const next = stamp();
    if (next !== last) {
      last = next;
      schedule();
    }
  }, POLL_MS);
  poller.unref?.();
}

function arm(dir: string): void {
  let target = dir;
  while (!existsSync(target) && dirname(target) !== target) {
    target = dirname(target);
  }
  const exact = target === dir;
  const watcher = watch(target, (_event, file) => {
    if (exact && existsSync(dir)) {
      if (!file || basename(String(file)) === FILE) {
        schedule();
      }
      return;
    }
    rearm();
    schedule();
  });
  watcher.on('error', () => {
    rearm();
  });
  watcher.unref?.();
  watchers.push(watcher);
}

function rearm(): void {
  if (!context || poller) {
    return;
  }
  closeWatchers();
  try {
    for (const dir of watchedDirs()) {
      arm(dir);
    }
  } catch {
    startPolling();
  }
}

function installSchema(): void {
  const source = join(getPackageDir(), SCHEMA_FILE);
  if (!existsSync(source)) {
    return;
  }
  const target = join(getConfigDir(), SCHEMA_FILE);
  try {
    const content = readFileSync(source);
    if (existsSync(target) && readFileSync(target).equals(content)) {
      return;
    }
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    copyFileSync(source, target);
  } catch (error) {
    warn(`${target}: could not copy the JSON Schema: ${errorMessage(error)}`);
  }
}

function hook(pi: ExtensionAPI): void {
  if (hookedApis.has(pi)) {
    return;
  }
  hookedApis.add(pi);
  pi.on('session_start', (_event, ctx) => {
    if (context === ctx) {
      return;
    }
    stopWatching();
    context = ctx;
    for (const message of pending.splice(0)) {
      warned.delete(message);
      warn(message);
    }
    installSchema();
    reload(false);
    if (ctx.mode === 'tui' || ctx.mode === 'rpc') {
      rearm();
    }
  });
  pi.on('session_shutdown', () => {
    stopWatching();
    context = undefined;
    warned.clear();
  });
}

export function defineExtensionConfig<S extends TObject>(
  pi: ExtensionAPI,
  options: {
    name: string;
    schema: S;
    mergeProject?: (part: JsonValue, below: Static<S>) => JsonValue;
  },
): ExtensionConfig<Static<S>> {
  const { name, schema, mergeProject } = options;
  const initial = toJson(Value.Default(schema, {}));
  if (!Value.Check(schema, initial) || !isJsonObject(initial)) {
    const [error] = Value.Errors(schema, initial);
    throw new Error(
      `${name}: every option needs a default (${jsonPath(name, error?.instancePath ?? '')}: ${error?.message})`,
    );
  }
  const listeners = new Set<(next: Static<S>, prev: Static<S>) => void>();
  const entry: Entry = {
    name,
    schema,
    value: initial,
    sources: {},
    lastValid: {},
    ...(mergeProject && {
      mergeProject: (part: JsonValue, below: JsonObject) =>
        Value.Check(schema, below) ? mergeProject(part, below) : part,
    }),
    changed(next, prev) {
      if (!Value.Check(schema, next) || !Value.Check(schema, prev)) {
        return;
      }
      for (const listener of listeners) {
        listener(next, prev);
      }
    },
  };
  entries.set(name, entry);
  hook(pi);
  compute(entry, readAll(), false);

  return {
    get() {
      const value = structuredClone(entry.value);
      if (!Value.Check(schema, value)) {
        throw new Error(
          `${name}: the merged options no longer match the schema`,
        );
      }
      return value;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    sources: () => ({ ...entry.sources }),
    files: () => layerPaths(),
  };
}
