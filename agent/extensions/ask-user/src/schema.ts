/* oxlint-disable new-cap -- TypeBox builders are capitalised functions */
/* oxlint-disable max-nested-calls -- a schema nests by nature */
import { Type } from 'typebox';

// Bounds are checked in validate.ts, so the model gets a precise message instead of a schema error.
const OptionSchema = Type.Object({
  label: Type.String({ description: 'Short choice text, unique within the question' }),
  description: Type.Optional(
    Type.String({ description: 'One line: the consequence of choosing it' }),
  ),
  recommended: Type.Optional(
    Type.Boolean({ description: 'Mark your recommended option; at most one' }),
  ),
});

const QuestionSchema = Type.Object({
  header: Type.String({ description: 'Short label, at most 12 characters' }),
  question: Type.String({ description: 'The full question' }),
  options: Type.Array(OptionSchema, { description: '2 to 6 options' }),
  multiSelect: Type.Optional(
    Type.Boolean({ description: 'Allow several answers (default false)' }),
  ),
  allowOther: Type.Optional(
    Type.Boolean({ description: 'Let the user type their own answer (default true)' }),
  ),
  default: Type.Optional(
    Type.Array(Type.String(), {
      description: 'Labels to assume when nobody can answer; shown as the answer then',
    }),
  ),
});

export const AskUserParamsSchema = Type.Object({
  questions: Type.Array(QuestionSchema, { description: '1 to 4 questions' }),
  context: Type.Optional(Type.String({ description: 'Short text shown above the questions' })),
});

const StatusSchema = Type.Union([
  Type.Literal('answered'),
  Type.Literal('cancelled'),
  Type.Literal('timeout'),
  Type.Literal('unavailable'),
]);

export const AskUserDetailsSchema = Type.Object({
  status: StatusSchema,
  questions: Type.Array(Type.Object({ header: Type.String(), question: Type.String() })),
  answers: Type.Array(
    Type.Object({
      header: Type.String(),
      selected: Type.Array(Type.String()),
      other: Type.Optional(Type.String()),
      source: Type.Union([Type.Literal('user'), Type.Literal('default'), Type.Literal('none')]),
    }),
  ),
  durationMs: Type.Number(),
});
