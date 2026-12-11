#!/usr/bin/env node
import { clearState, readState } from './cdp.js';

const state = readState();
if (state === undefined) {
  process.stdout.write('no browser is running\n');
} else {
  try {
    process.kill(state.pid, 'SIGTERM');
  } catch (error) {
    if (error.code !== 'ESRCH') {
      console.error(error.message);
      process.exit(1);
    }
  }
  clearState();
  process.stdout.write(`stopped pid ${state.pid}\n`);
}
