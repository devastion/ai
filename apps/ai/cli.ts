import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import { domains } from '../../domains/registry.ts';
import type { DomainDefinition } from '../../domains/registry.ts';
import { checkResources } from './check.ts';
import { buildDist } from './dist.ts';
import { runDoctor } from './doctor.ts';
import { describeError } from './error-message.ts';
import { runEval } from './eval.ts';
import { formatGapReport } from './gaps.ts';
import { createResource } from './new.ts';
import { watchBuild } from './watch.ts';

/** Where a command writes its output; tests capture it. */
export interface Io {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/** Where commands find the repository; tests point it at a fixture. */
export interface Context {
  readonly root: string;
  readonly domains: ReadonlyArray<DomainDefinition>;
  /** The home directory and environment that locate each Harness; default to the real ones. */
  readonly home?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

interface Command {
  readonly summary: string;
  readonly run: (
    args: ReadonlyArray<string>,
    io: Io,
    context: Context,
  ) => Promise<number>;
}

// Add a subcommand by adding an entry here.
const commands: Record<string, Command> = {
  build: {
    summary: 'Build the Domains into dist/ (ai build [--watch] [domain...])',
    run: async (args, io, context) => {
      if (args.includes('--watch')) {
        const names = args.filter((arg) => arg !== '--watch');
        const watcher = watchBuild({ ...context, names, io });
        await new Promise((resolve) => {
          process.once('SIGINT', resolve);
        });
        watcher.close();
        return 0;
      }
      try {
        buildDist({ ...context, names: args, io });
        return 0;
      } catch (error) {
        io.stderr(`${describeError(error)}\n`);
        return 1;
      }
    },
  },
  check: {
    summary:
      'Lint frontmatter, validate resources and requires, and report per-Harness gaps',
    run: async (_args, io, context) => {
      const diagnostics = checkResources(context.root, context.domains);
      for (const diagnostic of diagnostics) {
        io.stderr(`${diagnostic}\n`);
      }
      if (diagnostics.length > 0) {
        return 1;
      }
      io.stdout(formatGapReport(context.root, context.domains));
      return 0;
    },
  },
  doctor: {
    summary:
      'Show per Harness whether it reads the pinned build or the Dev checkout, and whether dist/ is stale',
    run: async (_args, io, context) => {
      const report = runDoctor({
        root: context.root,
        home: context.home ?? homedir(),
        env: context.env ?? process.env,
      });
      io.stdout(report.text);
      return report.isBroken ? 1 : 0;
    },
  },
  eval: {
    summary: 'Run skill evaluations (ai eval --help for subcommands)',
    run: async (args, io) => runEval(args, io),
  },
  new: {
    summary:
      'Scaffold a resource (ai new <domain|skill|prompt|role> <name> [--domain <domain>])',
    run: async (args, io, context) => {
      try {
        for (const path of createResource(
          context.root,
          context.domains,
          args,
        )) {
          io.stdout(`Wrote ${relative(context.root, path)}\n`);
        }
        return 0;
      } catch (error) {
        io.stderr(`${describeError(error)}\n`);
        return 1;
      }
    },
  },
};

function usage(): string {
  const width = Math.max(...Object.keys(commands).map((name) => name.length));
  const lines = Object.entries(commands).map(
    ([name, { summary }]) => `  ${name.padEnd(width)}  ${summary}`,
  );
  return `Usage: ai <command>\n\nCommands:\n${lines.join('\n')}\n`;
}

/** Runs the `ai` command in `argv` and returns its exit code. */
export async function main(
  argv: ReadonlyArray<string>,
  io: Io,
  context: Context = { root: join(import.meta.dirname, '../..'), domains },
): Promise<number> {
  const [name, ...rest] = argv;
  if (name === undefined || name === '--help' || name === '-h') {
    io.stdout(usage());
    return 0;
  }
  const command = Object.hasOwn(commands, name) ? commands[name] : undefined;
  if (!command) {
    io.stderr(`Unknown command: ${name}\n\n${usage()}`);
    return 1;
  }
  return command.run(rest, io, context);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = await main(process.argv.slice(2), {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
}
