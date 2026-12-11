import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import type { IConfiguration } from 'dependency-cruiser';

const PACKAGES_ROOT = 'packages';
const R = PACKAGES_ROOT;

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
  ],
  options: {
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
