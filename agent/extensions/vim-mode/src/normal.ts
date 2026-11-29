/* oxlint-disable complexity, no-magic-numbers -- `feed` and `idle` are flat key dispatch tables */
// Pure Normal-mode key parser: `(state, key) → { state, step }`. It never touches the buffer.
import type { InsertAt, MotionKey, Operator, OperatorTarget } from './core.ts';

export type Step =
  | { readonly kind: 'pending'; readonly display: string }
  | { readonly kind: 'motion'; readonly motion: MotionKey; readonly count: number | undefined }
  | {
      readonly kind: 'operate';
      readonly op: Operator;
      readonly target: OperatorTarget;
      readonly count: number | undefined;
    }
  | { readonly kind: 'insert'; readonly at: InsertAt }
  | { readonly kind: 'paste'; readonly before: boolean; readonly count: number }
  | { readonly kind: 'undo' }
  | { readonly kind: 'redo' }
  | { readonly kind: 'passthrough' }
  | { readonly kind: 'cancel' };

export type NormalState = {
  readonly count: string;
  readonly op: Operator | undefined;
  readonly opCount: string;
  readonly prefix: 'g' | 'i' | 'a' | undefined;
};

export type Transition = {
  readonly state: NormalState;
  readonly step: Step;
};

export const INITIAL_STATE: NormalState = {
  count: '',
  op: undefined,
  opCount: '',
  prefix: undefined,
};

const MOTIONS: readonly MotionKey[] = ['h', 'l', 'j', 'k', 'w', 'b', 'e', '0', '^', '$', 'G'];
const OPERATORS: readonly Operator[] = ['d', 'c', 'y'];
const TEXT_OBJECTS: ReadonlySet<string> = new Set('w"\'`()b[]{}B<>');
const INSERTS: readonly InsertAt[] = ['i', 'a', 'I', 'A', 'o', 'O'];
const CTRL_R = new Set(['\u0012', 'ctrl+r']);

const CANCEL: Step = { kind: 'cancel' };

function motionKey(key: string): MotionKey | undefined {
  return MOTIONS.find((m) => m === key);
}

function operatorKey(key: string): Operator | undefined {
  return OPERATORS.find((o) => o === key);
}

function insertKey(key: string): InsertAt | undefined {
  return INSERTS.find((i) => i === key);
}

function isPrintable(key: string): boolean {
  const point = key.codePointAt(0);
  return point !== undefined && String.fromCodePoint(point) === key && point >= 32 && point !== 127;
}

export function pendingDisplay(state: NormalState): string {
  return `${state.count}${state.op ?? ''}${state.opCount}${state.prefix ?? ''}`;
}

function isIdle(state: NormalState): boolean {
  return pendingDisplay(state) === '';
}

function total(state: NormalState): number | undefined {
  if (state.count === '' && state.opCount === '') {
    return undefined;
  }
  return (Number(state.count) || 1) * (Number(state.opCount) || 1);
}

function done(step: Step): Transition {
  return { state: INITIAL_STATE, step };
}

function pending(state: NormalState): Transition {
  return { state, step: { kind: 'pending', display: pendingDisplay(state) } };
}

function motionOrOperate(state: NormalState, key: MotionKey): Transition {
  const count = total(state);
  if (state.op) {
    return done({ kind: 'operate', op: state.op, target: { type: 'motion', key }, count });
  }
  return done({ kind: 'motion', motion: key, count });
}

function operatorPending(state: NormalState, op: Operator, key: string): Transition {
  if (key === op) {
    return done({ kind: 'operate', op, target: { type: 'line' }, count: total(state) });
  }
  if (key === 'i' || key === 'a' || key === 'g') {
    return pending({ ...state, prefix: key });
  }
  const motion = motionKey(key);
  return motion ? motionOrOperate(state, motion) : done(CANCEL);
}

const SHORTCUTS: Readonly<Record<string, { op: Operator; target: OperatorTarget }>> = {
  x: { op: 'd', target: { type: 'motion', key: 'l' } },
  X: { op: 'd', target: { type: 'motion', key: 'h' } },
  D: { op: 'd', target: { type: 'motion', key: '$' } },
  C: { op: 'c', target: { type: 'motion', key: '$' } },
  s: { op: 'c', target: { type: 'motion', key: 'l' } },
  S: { op: 'c', target: { type: 'line' } },
  Y: { op: 'y', target: { type: 'line' } },
};

function idle(state: NormalState, key: string): Transition {
  const op = operatorKey(key);
  if (op) {
    return pending({ ...state, op });
  }
  if (key === 'g') {
    return pending({ ...state, prefix: 'g' });
  }
  const motion = motionKey(key);
  if (motion) {
    return motionOrOperate(state, motion);
  }
  const shortcut = SHORTCUTS[key];
  if (shortcut) {
    return done({ kind: 'operate', ...shortcut, count: total(state) });
  }
  const at = insertKey(key);
  if (at) {
    return done({ kind: 'insert', at });
  }
  if (key === 'p' || key === 'P') {
    return done({ kind: 'paste', before: key === 'P', count: total(state) ?? 1 });
  }
  if (key === 'u') {
    return done({ kind: 'undo' });
  }
  // Non-goal keys (v . m q / f t ; , % ~ r J > < Z :) and any other printable key cancel.
  return done(isPrintable(key) ? CANCEL : { kind: 'passthrough' });
}

export function feed(state: NormalState, key: string): Transition {
  if (key === '\u001B' || key === 'escape') {
    return done(isIdle(state) ? { kind: 'passthrough' } : CANCEL);
  }
  if (CTRL_R.has(key) && isIdle(state)) {
    return done({ kind: 'redo' });
  }
  if (!isPrintable(key)) {
    return done(isIdle(state) ? { kind: 'passthrough' } : CANCEL);
  }

  if (state.prefix === 'g') {
    return key === 'g' ? motionOrOperate({ ...state, prefix: undefined }, 'gg') : done(CANCEL);
  }
  if ((state.prefix === 'i' || state.prefix === 'a') && state.op) {
    if (!TEXT_OBJECTS.has(key)) {
      return done(CANCEL);
    }
    return done({
      kind: 'operate',
      op: state.op,
      target: { type: 'textObject', scope: state.prefix, object: key },
      count: total(state),
    });
  }

  const inOperator = state.op !== undefined;
  const digits = inOperator ? state.opCount : state.count;
  if (/^[1-9]$/u.test(key) || (key === '0' && digits !== '')) {
    return pending(
      inOperator
        ? { ...state, opCount: state.opCount + key }
        : { ...state, count: state.count + key },
    );
  }
  return state.op ? operatorPending(state, state.op, key) : idle(state, key);
}
