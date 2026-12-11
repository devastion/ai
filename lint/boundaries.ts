// Deep-module enforcement for dependency-cruiser (`vp run lint:boundaries`, part of `vp run check`).
//
// Each workspace package under packages/ is a deep module: a lot of behaviour behind a small interface. Its entry
// points are the files its package.json "exports" names (for an extension: src/index.ts and src/config.ts); every
// other file is private to the package. Code elsewhere reaches a package only through its entry points, and a
// package's own files, its tests included, import each other freely. Conventions: packages/README.md.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import type { IConfiguration } from 'dependency-cruiser';

/** Where packages live: one directory per package, each with a package.json. */
const PACKAGES_ROOT = 'packages';
const R = PACKAGES_ROOT;

/** Every file an exports map names, through nested conditions. */
function exportTargets(field: unknown): Array<string> {
  if (typeof field === 'string') {
    return [field];
  }
  if (field === null || typeof field !== 'object') {
    return [];
  }
  return Object.values(field).flatMap(exportTargets);
}

const escapeRegExp = (text: string) =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

const entryPoints = readdirSync(R, { withFileTypes: true })
  .filter(
    (dir) =>
      dir.isDirectory() && existsSync(posix.join(R, dir.name, 'package.json')),
  )
  .flatMap((dir) => {
    const manifest: unknown = JSON.parse(
      readFileSync(posix.join(R, dir.name, 'package.json'), 'utf8'),
    );
    const exports =
      typeof manifest === 'object' && manifest !== null && 'exports' in manifest
        ? manifest.exports
        : undefined;
    return exportTargets(exports).map((target) =>
      posix.join(R, dir.name, target),
    );
  });
/** The entry points of every package, as one anchored pattern. */
const ENTRY_POINTS = `^(${entryPoints.map(escapeRegExp).join('|')})$`;

export default {
  forbidden: [
    {
      name: 'entrypoint-boundary-from-outside',
      comment:
        'Code outside packages/ (apps, tools, scripts) may import a package only through the files its package.json exports.',
      severity: 'error',
      from: { pathNot: `^${R}/` },
      to: { path: `^${R}/[^/]+/`, pathNot: ENTRY_POINTS },
    },
    {
      name: 'entrypoint-boundary-across-packages',
      comment:
        "A package's own files (its tests included) import each other freely, but reach another package only through the files its package.json exports.",
      severity: 'error',
      from: { path: `^${R}/([^/]+)/` },
      to: { path: `^${R}/[^/]+/`, pathNot: [`^${R}/$1/`, ENTRY_POINTS] },
    },
    {
      name: 'tests-folder-is-private',
      comment:
        "A package's tests/ folder is reachable only from that package's tests: nothing else imports its fixtures.",
      severity: 'error',
      from: { pathNot: `^${R}/[^/]+/tests/` },
      to: { path: `^${R}/[^/]+/tests/` },
    },
    {
      name: 'no-circular',
      comment: 'No dependency cycles.',
      severity: 'error',
      from: {},
      to: { circular: true, viaOnly: { dependencyTypesNot: ['type-only'] } },
    },

    // --- Layering (not enforced yet) ------------------------------------------------------------------------------
    // The rules above control HOW a package is imported (through its entry points). Layering controls WHICH packages
    // may depend on which, e.g. that @devastion/config depends on no other workspace package:
    //
    // {
    //   name: 'config-depends-on-no-package',
    //   severity: 'error',
    //   from: { path: `^${R}/config/` },
    //   to: { path: `^${R}/`, pathNot: `^${R}/config/` },
    // },
  ],
  options: {
    // Generated code and eval fixtures (sample projects, not workspace code).
    exclude: {
      path: String.raw`(^|/)(node_modules|dist|\.stage)/|^tools/evals/fixtures/`,
    },
    doNotFollow: { path: '(^|/)node_modules/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'types', 'default'],
      extensions: ['.ts', '.js', '.json'],
    },
  },
} satisfies IConfiguration;
