import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isObject, parseJson } from '../json.ts';
import type { Json } from '../json.ts';

export interface PackageTypes {
  name: string;
  version: string;
  root: string;
  entry: string;
  typed: boolean;
}

const NAME = /^(?:@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*(?:\/[\w.~-]+)*$/i;
const CONDITIONS = ['types', 'typings', 'import', 'node', 'require', 'default'];
const DECLARATION = /\.d\.[cm]?ts$/;

interface PackageSpec {
  name: string;
  subpath: string;
}

function splitName(spec: string): PackageSpec {
  const parts = spec.split('/');
  const size = spec.startsWith('@') ? 2 : 1;
  const rest = parts.slice(size).join('/');
  return {
    name: parts.slice(0, size).join('/'),
    subpath: rest === '' ? '.' : `./${rest}`,
  };
}

function findPackageDir(name: string, cwd: string): string | undefined {
  for (let dir = cwd; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) {
      return candidate;
    }
    if (dirname(dir) === dir) {
      return undefined;
    }
  }
}

function readManifest(dir: string): Record<string, Json> {
  const manifest = parseJson(readFileSync(join(dir, 'package.json'), 'utf8'));
  return isObject(manifest) ? manifest : {};
}

function pickTarget(
  value: Json | undefined,
  wantTypes: boolean,
): string | undefined {
  if (typeof value === 'string') {
    return !wantTypes || DECLARATION.test(value) ? value : undefined;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = pickTarget(item, wantTypes);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  }
  if (!isObject(value)) {
    return undefined;
  }
  for (const condition of CONDITIONS) {
    const found = pickTarget(value[condition], wantTypes);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

function exportsEntry(
  exportsField: Json | undefined,
  subpath: string,
  wantTypes: boolean,
): string | undefined {
  if (exportsField === undefined) {
    return undefined;
  }
  const isMap =
    isObject(exportsField) &&
    Object.keys(exportsField).some((key) => key.startsWith('.'));
  if (!isMap) {
    return subpath === '.' ? pickTarget(exportsField, wantTypes) : undefined;
  }
  return pickTarget(exportsField[subpath], wantTypes);
}

function existingFile(path: string): string | undefined {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true
    ? path
    : undefined;
}

export function declarationFor(base: string): string | undefined {
  const stem = base.replace(/\.(?:[cm]?js|[cm]?ts)$/, '');
  const ext = /\.([cm]?)js$/.exec(base)?.[1] ?? '';
  const candidates = [
    ...(DECLARATION.test(base) ? [base] : []),
    `${stem}.d.${ext}ts`,
    `${stem}.d.ts`,
    join(base, 'index.d.ts'),
  ];
  return candidates.find((path) => existingFile(path) !== undefined);
}

function within(root: string, path: string): boolean {
  const rel = relative(realpathSync(root), realpathSync(path));
  return (
    rel !== '' &&
    rel !== '..' &&
    !rel.startsWith(`..${sep}`) &&
    !isAbsolute(rel)
  );
}

function entryIn(
  dir: string,
  manifest: Record<string, Json>,
  subpath: string,
): { entry: string; typed: boolean } | undefined {
  const typesTarget =
    exportsEntry(manifest.exports, subpath, true) ??
    (subpath === '.'
      ? [manifest.types, manifest.typings].find((v) => typeof v === 'string')
      : undefined);
  const jsTarget =
    exportsEntry(manifest.exports, subpath, false) ??
    (subpath === '.'
      ? [manifest.module, manifest.main].find((v) => typeof v === 'string')
      : subpath);
  const candidates = [
    typeof typesTarget === 'string'
      ? existingFile(resolve(dir, typesTarget))
      : undefined,
    typeof jsTarget === 'string'
      ? declarationFor(resolve(dir, jsTarget))
      : undefined,
    subpath === '.'
      ? existingFile(join(dir, 'index.d.ts'))
      : declarationFor(resolve(dir, subpath)),
  ];
  const typed = candidates.find((p) => p !== undefined && within(dir, p));
  if (typed !== undefined) {
    return { entry: typed, typed: true };
  }
  const js =
    typeof jsTarget === 'string'
      ? (existingFile(resolve(dir, jsTarget)) ??
        existingFile(resolve(dir, `${jsTarget}.js`)) ??
        existingFile(resolve(dir, jsTarget, 'index.js')))
      : existingFile(join(dir, 'index.js'));
  return js !== undefined && within(dir, js)
    ? { entry: js, typed: false }
    : undefined;
}

export function resolvePackage(spec: string, cwd: string): PackageTypes {
  if (!NAME.test(spec) || spec.split('/').includes('..')) {
    throw new Error(`outline: "${spec}" is not a package name`);
  }
  const { name, subpath } = splitName(spec);
  const dir = findPackageDir(name, cwd);
  if (dir === undefined) {
    throw new Error(
      `outline: ${name} is not installed in a node_modules at or above ${cwd}`,
    );
  }
  const manifest = readManifest(dir);
  const version = typeof manifest.version === 'string' ? manifest.version : '?';
  const own = entryIn(dir, manifest, subpath);
  if (own?.typed === true) {
    return { name: spec, version, root: dir, ...own };
  }
  const typesName = `@types/${name.replace(/^@/, '').replace('/', '__')}`;
  const typesDir = findPackageDir(typesName, cwd);
  const fromTypes = typesDir
    ? entryIn(typesDir, readManifest(typesDir), subpath)
    : undefined;
  if (typesDir !== undefined && fromTypes?.typed === true) {
    return { name: spec, version, root: typesDir, ...fromTypes };
  }
  if (own !== undefined) {
    return { name: spec, version, root: dir, ...own };
  }
  throw new Error(
    `outline: found ${name}@${version} at ${dir} but no entry file for ${subpath === '.' ? 'it' : subpath}`,
  );
}

export function reexportTarget(
  fromFile: string,
  source: string,
  root: string,
): string | undefined {
  if (!source.startsWith('.')) {
    return undefined;
  }
  const base = resolve(dirname(fromFile), source);
  const found = DECLARATION.test(fromFile)
    ? declarationFor(base)
    : (existingFile(base) ??
      existingFile(`${base}.js`) ??
      existingFile(join(base, 'index.js')));
  return found !== undefined && within(root, found) ? found : undefined;
}
