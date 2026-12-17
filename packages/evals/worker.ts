type WorkerRecord =
  | { type: 'error'; reason: 'plan' | 'failed' }
  | { type: 'progress'; text: string }
  | {
      type: 'report';
      id: string;
      status: 'complete' | 'incomplete' | 'cancelled';
    };

const send = (record: WorkerRecord) =>
  process.stdout.write(`${JSON.stringify(record)}\n`);

async function main() {
  const [approval, mode, target, model, option] = process.argv.slice(2);
  if (mode !== 'run' && mode !== 'triggers' && mode !== 'improve') {
    throw new Error('Invalid worker mode');
  }
  const [{ liveOptions }, { live, prepareRun }] = await Promise.all([
    import('./options.ts'),
    import('./live.ts'),
  ]);
  const options = liveOptions(mode, {
    skill: target === '--all' ? undefined : target,
    all: target === '--all',
    model,
    repetitions: mode === 'run' ? undefined : option,
    component: mode === 'run' ? option : undefined,
  });
  if (prepareRun(options).approval !== approval) {
    send({ type: 'error', reason: 'plan' });
    return 1;
  }
  return live(options, undefined, {
    progress: (text) => send({ type: 'progress', text }),
    report: (id, status) => send({ type: 'report', id, status }),
  });
}

if (import.meta.main) {
  try {
    process.exitCode = await main();
  } catch {
    send({ type: 'error', reason: 'failed' });
    process.exitCode = 1;
  }
}
