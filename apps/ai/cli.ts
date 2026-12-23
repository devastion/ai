import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import { domains } from '../../domains/registry.ts';
import type { DomainDefinition } from '../../domains/registry.ts';
import { buildMarketplace } from './build-marketplace.ts';
import { buildPi } from './build.ts';
import { check } from './check.ts';
import { runEval } from './eval.ts';
import { createResource } from './new.ts';
import { watchBuild } from './watch.ts';

export interface Io {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

/** Where commands find the repository; tests point it at a fixture. */
export interface Context {
  root: string;
  domains: ReadonlyArray<DomainDefinition>;
}

interface Command {
  summary: string;
  run: (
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
        const watcher = watchBuild(context.root, context.domains, names, io);
        await new Promise((resolve) => {
          process.once('SIGINT', resolve);
        });
        watcher.close();
        return 0;
      }
      try {
        const out = buildPi(context.root, context.domains, args);
        io.stdout(`Wrote ${relative(context.root, out)}\n`);
        const marketplace = buildMarketplace(context.root, context.domains);
        io.stdout(`Wrote ${relative(context.root, marketplace.out)}\n`);
        for (const { domain, role, tools } of marketplace.dropped) {
          io.stderr(
            `Claude: Role ${domain}:${role} drops tools with no Claude name: ${tools.join(', ')}\n`,
          );
        }
        return 0;
      } catch (error) {
        io.stderr(`${error instanceof Error ? error.message : error}\n`);
        return 1;
      }
    },
  },
  check: {
    summary: 'Lint frontmatter and validate resources and requires',
    run: async (_args, io, context) => {
      const diagnostics = check(context.root, context.domains);
      for (const diagnostic of diagnostics) {
        io.stderr(`${diagnostic}\n`);
      }
      return diagnostics.length > 0 ? 1 : 0;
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
        io.stderr(`${error instanceof Error ? error.message : error}\n`);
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
