import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { execa } from 'execa';

import release from './pi-bolt-release.json' with { type: 'json' };
import { stagePiBoltExtensions } from './stage-pi-bolt.ts';

const ROOT = join(import.meta.dirname, '..');
const REPOSITORY = `https://github.com/${release.source.owner}/${release.source.repo}`;
const TAG = `bolt-v${release.version}`;

const NODE_ARGUMENTS = 2;
if (process.argv.slice(NODE_ARGUMENTS).length > 0) {
  throw new Error('build:native does not accept arguments');
}

const platform = `${process.platform}-${process.arch}`;
const runtime = Object.values(release.runtimes).find((entry) => entry.platform === platform);
if (runtime === undefined) {
  throw new Error(`No pinned Pi-Bolt runtime hash for ${platform}`);
}

const work = await mkdtemp(join(tmpdir(), 'pi-bolt-build-'));
const source = join(work, 'source');
const plugins = join(work, 'plugins');
const output = join(work, 'out');

async function run(command: string, args: string[], cwd: string): Promise<void> {
  await execa(command, args, {
    cwd,
    stdio: 'inherit',
    env: { HOME: work, PI_CODING_AGENT_DIR: join(work, 'profile') },
  });
}

try {
  await run(
    'git',
    ['clone', '--quiet', '--depth', '1', '--branch', TAG, `${REPOSITORY}.git`, source],
    work,
  );
  const revision = await execa('git', ['rev-parse', 'HEAD'], { cwd: source });
  if (revision.stdout !== release.source.revision) {
    throw new Error(`Unexpected Pi-Bolt source revision: ${revision.stdout}`);
  }
  await run('npm', ['ci', '--include=dev', '--ignore-scripts', '--no-audit', '--no-fund'], source);
  await run('npm', ['run', 'build:offline'], source);

  const runtimeName = `pi-bolt-runtime-${runtime.platform}`;
  const response = await fetch(`${REPOSITORY}/releases/download/${TAG}/${runtimeName}.tar.gz`);
  if (!response.ok) {
    throw new Error(`Runtime download failed: ${response.status} ${response.statusText}`);
  }
  const archive = Buffer.from(await response.arrayBuffer());
  if (`sha256-${createHash('sha256').update(archive).digest('base64')}` !== runtime.hash) {
    throw new Error('Pi-Bolt runtime checksum mismatch');
  }
  const archivePath = join(work, 'runtime.tar.gz');
  await writeFile(archivePath, archive);
  await run('tar', ['-xzf', archivePath, '-C', work], work);
  await mkdir(join(source, '.work', 'runtime'), { recursive: true });
  await cp(join(work, runtimeName, 'bun'), join(source, '.work', 'runtime', 'bun'));

  await stagePiBoltExtensions({
    mode: 'compiled',
    source: ROOT,
    yaml: join(source, 'node_modules', 'yaml'),
    output: plugins,
  });
  await run(
    'bash',
    [
      'scripts/build-pi.sh',
      '--plugins',
      join(plugins, 'plugins.ts'),
      '--jit',
      'on',
      '--out',
      output,
    ],
    source,
  );
  for (const path of [join(ROOT, 'dist'), join(ROOT, 'dist', 'bin')]) {
    try {
      const stat = await lstat(path);
      if (stat.isSymbolicLink()) {
        throw new Error(`Output path is a symlink: ${path}`);
      }
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        throw error;
      }
    }
  }
  await mkdir(join(ROOT, 'dist', 'bin'), { recursive: true });
  await cp(output, join(ROOT, 'dist', 'bin'), { recursive: true });
  process.stdout.write(`Built ${join(ROOT, 'dist', 'bin', 'pi')}\n`);
} finally {
  await rm(work, { recursive: true, force: true });
}
