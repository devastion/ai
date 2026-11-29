import { isRecord } from '@devastion/pi-lib';
import { Type } from 'typebox';
import { Value } from 'typebox/value';

import { emptyState } from './state.ts';
import type { TodoState } from './state.ts';

/* oxlint-disable new-cap, unicorn/max-nested-calls -- TypeBox uses capitalized nested builders */
const ItemSchema = Type.Object({
  id: Type.Integer({ minimum: 1 }),
  title: Type.String({ minLength: 1, maxLength: 120 }),
  status: Type.Union([
    Type.Literal('pending'),
    Type.Literal('in_progress'),
    Type.Literal('done'),
    Type.Literal('blocked'),
    Type.Literal('cancelled'),
  ]),
  source: Type.Union([Type.Literal('agent'), Type.Literal('user'), Type.Literal('plan')]),
  note: Type.Optional(Type.String({ maxLength: 300 })),
  verify: Type.Optional(Type.String()),
});
const StateSchema = Type.Object({
  items: Type.Array(ItemSchema, { maxItems: 50 }),
  nextId: Type.Integer({ minimum: 1 }),
  link: Type.Optional(Type.Object({ repo: Type.String(), issue: Type.Integer({ minimum: 1 }) })),
});
/* oxlint-enable new-cap, unicorn/max-nested-calls */
function parse(value: unknown): TodoState | undefined {
  // oxlint-disable-next-line new-cap -- TypeBox's Value.Check is capitalized
  if (!Value.Check(StateSchema, value)) {
    return undefined;
  }
  const ids = new Set(value.items.map((item) => item.id));
  if (
    ids.size !== value.items.length ||
    value.items.some((item) => item.id >= value.nextId) ||
    value.items.filter((item) => item.status === 'in_progress').length > 1 ||
    value.items.some(
      (item) =>
        (item.status === 'blocked' || item.status === 'cancelled') &&
        (item.note?.trim() ?? '') === '',
    )
  ) {
    return undefined;
  }
  return value;
}
function entryState(entry: unknown): TodoState | undefined {
  if (!isRecord(entry)) {
    return undefined;
  }
  if (entry['type'] === 'custom' && entry['customType'] === 'todo:state') {
    return parse(entry['data']);
  }
  const { message } = entry;
  if (
    entry['type'] === 'message' &&
    isRecord(message) &&
    message['role'] === 'toolResult' &&
    message['toolName'] === 'todo' &&
    message['isError'] !== true
  ) {
    return parse(message['details']);
  }
  return undefined;
}
export function restore(branch: readonly unknown[]): TodoState {
  for (const entry of branch.toReversed()) {
    const found = entryState(entry);
    if (found !== undefined) {
      return found;
    }
  }
  return emptyState();
}
