import { parseArgs } from 'node:util';

import { defaults, envModel } from '@devastion/evals/config';
import { liveOptions } from '@devastion/evals/options';
import type { LiveCommand } from '@devastion/evals/options';
import { defineCommand, parseArgs as parseCittyArgs, renderUsage } from 'citty';
import type { ArgsDef } from 'citty';
type SavedCommand = 'report' | 'compare' | 'matrix';

function liveArgs(name: LiveCommand) {
  return {
    skill: {
      type: 'positional',
      required: name === 'improve',
      description: 'Repository skill',
    },
    model: {
      type: 'string',
      valueHint: 'provider/id',
      description:
        'Built-in model (default: EVAL_MODEL; asks in a terminal when unset)',
    },
    ...(name !== 'improve' && {
      all: {
        type: 'boolean',
        description: 'Evaluate all skills instead of one',
      },
    }),
    ...(name === 'run' && {
      component: {
        type: 'string',
        description:
          'Compare with and without instructions or references for a single skill',
      },
    }),
    ...(name !== 'run' && {
      repetitions: {
        type: 'string',
        default: defaults.repetitions,
        description: 'Repetitions per query (1–25)',
      },
    }),
    ...(name === 'improve' && {
      iterations: {
        type: 'string',
        default: defaults.iterations,
        description: 'Maximum iterations (1–10)',
      },
      seed: {
        type: 'string',
        default: defaults.seed,
        description: 'Split seed',
      },
    }),
  } as const satisfies ArgsDef;
}

function savedArgs(name: SavedCommand) {
  return {
    run: {
      type: 'positional',
      required: true,
      description: name === 'compare' ? 'Baseline run ID' : 'Saved run ID',
    },
    ...(name === 'compare' && {
      candidate: {
        type: 'positional',
        required: true,
        description: 'Candidate run ID',
      },
    }),
  } as const satisfies ArgsDef;
}

const subCommands = {
  run: {
    meta: {
      name: 'run',
      description: 'Compare answers with and without a skill',
    },
    args: liveArgs('run'),
  },
  triggers: {
    meta: {
      name: 'triggers',
      description: 'Measure automatic skill selection',
    },
    args: liveArgs('triggers'),
  },
  improve: {
    meta: {
      name: 'improve',
      description: 'Evaluate a new description without editing the skill',
    },
    args: liveArgs('improve'),
  },
  report: {
    meta: {
      name: 'report',
      description: 'Regenerate a saved HTML report offline',
    },
    args: savedArgs('report'),
  },
  compare: {
    meta: { name: 'compare', description: 'Compare two saved runs offline' },
    args: savedArgs('compare'),
  },
  matrix: {
    meta: {
      name: 'matrix',
      description: 'Show selection matrices for a trigger or improvement run',
    },
    args: savedArgs('matrix'),
  },
  interactive: {
    meta: {
      name: 'interactive',
      description: 'Guided setup or recent reports (terminal only)',
    },
    args: {},
  },
};

const cli = defineCommand({
  meta: { name: 'pnpm run evals', description: 'Skill evaluations' },
  subCommands,
});

function isCommandName(name: string): name is keyof typeof subCommands {
  return Object.hasOwn(subCommands, name);
}

function commandFor(name: string | undefined) {
  if (!name || !isCommandName(name)) {
    return undefined;
  }
  return subCommands[name];
}

const flags = Object.fromEntries(
  Object.values(subCommands).flatMap(({ args }: { args: ArgsDef }) =>
    Object.entries(args).flatMap(([key, { type }]) =>
      type === 'boolean' || type === 'string' ? [[key, { type }]] : [],
    ),
  ),
);

export function parseCommand(args: Array<string>) {
  const {
    positionals: [name, ...positionals],
    values,
    tokens,
  } = parseArgs({
    args,
    allowPositionals: true,
    tokens: true,
    options: { ...flags, help: { type: 'boolean', short: 'h' } },
  });
  const command = commandFor(name);
  if (values.help || args.length === 0) {
    return { command: 'help' as const, helpFor: command };
  }
  if (!command) {
    throw new Error('Unknown command. Run pnpm run evals --help');
  }
  const defs: ArgsDef = command.args;
  if (
    Object.keys(values).some((key) => !Object.hasOwn(defs, key)) ||
    positionals.length >
      Object.values(defs).filter(({ type }) => type === 'positional').length
  ) {
    throw new Error(`Unexpected arguments. Run pnpm run evals ${name} --help`);
  }
  if (name === 'run' || name === 'triggers' || name === 'improve') {
    const index = tokens.find(({ kind }) => kind === 'positional')?.index;
    const rest = args.filter((_, i) => i !== index);
    return liveOptions(
      name,
      parseCittyArgs<ReturnType<typeof liveArgs>>(rest, defs),
    );
  }
  if (name === 'interactive') {
    throw new Error('Use pnpm run evals interactive without arguments');
  }
  const [target, candidate] = positionals;
  const valid = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
  if (!target || !valid.test(target)) {
    throw new Error(`${name} requires a valid saved run ID`);
  }
  if (name === 'compare') {
    if (!candidate || !valid.test(candidate)) {
      throw new Error('compare requires a valid candidate run ID');
    }
    return { command: name, target, candidate } as const;
  }
  if (name === 'report') {
    return { command: name, target } as const;
  }
  if (name === 'matrix') {
    return { command: name, target } as const;
  }
  throw new Error('Unknown command. Run pnpm run evals --help');
}

async function main(args: Array<string>) {
  const terminal = process.stdin.isTTY && process.stdout.isTTY;
  const guided =
    (args.length === 0 && terminal) ||
    (args.length === 1 && args[0] === 'interactive');
  if (guided && !terminal) {
    throw new Error('Interactive mode requires a terminal');
  }
  const ui = guided ? await import('./interactive.ts') : undefined;
  let selected = ui
    ? await ui.interactiveArgs(
        Object.values(subCommands)
          .filter(({ meta }) => meta.name !== 'interactive')
          .map(({ meta }) => ({ value: meta.name, label: meta.description })),
      )
    : args;
  if (!selected) {
    return;
  }
  const prompts = () => ui ?? import('./interactive.ts');
  const [name] = selected;
  if (
    terminal &&
    (name === 'run' || name === 'triggers' || name === 'improve') &&
    !envModel() &&
    !selected.some((arg) => /^(?:--model(?:=|$)|--help$|-h$)/.test(arg))
  ) {
    parseCommand([...selected, '--model=provider/model']);
    const model = await (await prompts()).chooseModel();
    if (!model) {
      return;
    }
    selected = [...selected, `--model=${model}`];
  }

  const options = parseCommand(selected);
  if (options.command === 'help') {
    const usage = options.helpFor
      ? await renderUsage(options.helpFor, cli)
      : await renderUsage(cli);
    process.stdout.write(`${usage}\n`);
  } else if (options.command === 'report') {
    const { regenerateReport } = await import('@devastion/evals/report');
    process.stdout.write(`Report: ${regenerateReport(options.target)}\n`);
  } else if (options.command === 'compare' || options.command === 'matrix') {
    const { readReport } = await import('@devastion/evals/report');
    const { compareReports, selectionMatrices } =
      await import('@devastion/evals/analysis');
    const { data } = readReport(options.target);
    const output =
      options.command === 'compare'
        ? compareReports(data, readReport(options.candidate).data)
        : selectionMatrices(data);
    if (!output) {
      throw new Error('No trigger observations in this run');
    }
    process.stdout.write(`${output}\n`);
  } else if ('model' in options) {
    if (terminal && !(await (await prompts()).ensureApiKey(options.model))) {
      return;
    }
    const { live } = await import('@devastion/evals/live');
    process.exitCode = await live(options, ui?.confirmRun);
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
