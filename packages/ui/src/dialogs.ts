// The kit's dialogs: every Extension asks the user through these, so menus look and behave the same everywhere. Each
// dialog announces the User wait before it waits, shows a kit component through `ctx.ui.custom()`, and falls back to
// Pi's built-in dialogs where custom UI is unavailable (RPC). Without a UI at all (`!ctx.hasUI`), the caller decides.
import type {
  ExtensionAPI,
  ExtensionContext,
  ExtensionUIContext,
} from '@earendil-works/pi-coding-agent';
import { multiSelectFallback, selectFallback, withBody } from './fallback.ts';
import { ListView } from './list-view.ts';
import type { ListItem, ListResult } from './list-view.ts';
import { DialogComponent, Panel } from './panel.ts';
import { show } from './show.ts';
import type { Shown } from './show.ts';
import { TextView } from './text-view.ts';
import { summary, WizardView } from './wizard-view.ts';
import type { StepAnswer, WizardStepSpec } from './wizard-view.ts';

/** The event a dialog emits before it waits for the user, with a UserWait payload (notify listens for it). */
export const USER_WAIT_EVENT = 'user:blocked';

export interface UserWait {
  /** The extension that waits. */
  source: string;
  /** What it waits for: the dialog's summary, else its title. */
  summary: string;
}

const OTHER_LABEL = 'Other (write your own answer)';
const OTHER_PROMPT = 'Your answer:';
const SUBMIT_TITLE = 'Submit these answers?';

/** The part of the extension context a dialog needs. */
export type DialogContext = Pick<ExtensionContext, 'ui'>;

export interface DialogOptions {
  title: string;
  /** What the User wait announcement says; defaults to the title. */
  summary?: string | undefined;
  /** Longer text under the title; it scrolls when long. */
  body?: string | undefined;
  /** Closes the dialog as a cancel when aborted. */
  signal?: AbortSignal | undefined;
}

export interface Choice<V extends string> {
  value: V;
  label: string;
  description?: string | undefined;
}

/** A last menu entry that lets the user write their own answer. */
export interface OtherOption {
  label?: string | undefined;
  /** The text field's prompt. */
  prompt?: string | undefined;
}

export interface SelectOptions<V extends string> extends DialogOptions {
  options: ReadonlyArray<Choice<V>>;
  other?: OtherOption | undefined;
}

/** A picked option, or the user's own answer. */
export type Picked<V extends string> = { value: V } | { other: string };

/** The checked options, in menu order, and the user's own answer if they wrote one. */
export interface MultiPicked<V extends string> {
  values: Array<V>;
  other?: string;
}

export interface InputOptions extends DialogOptions {
  placeholder?: string | undefined;
}

export interface EditorOptions {
  title: string;
  summary?: string | undefined;
  body?: string | undefined;
  prefill?: string | undefined;
}

export type WizardStep =
  | {
      kind: 'select' | 'multiSelect';
      /** The tab's label. */
      title: string;
      prompt: string;
      options: ReadonlyArray<Choice<string>>;
      other?: OtherOption | undefined;
    }
  | {
      kind: 'input';
      title: string;
      prompt: string;
      placeholder?: string | undefined;
    };

/** A step's answer: Picked for select, MultiPicked for multiSelect, the text for input. */
export type WizardAnswer =
  | Picked<string>
  | MultiPicked<string>
  | { text: string };

export interface WizardOptions extends DialogOptions {
  steps: ReadonlyArray<WizardStep>;
}

export interface Dialogs {
  /** The picked option or the user's own answer; undefined when cancelled. */
  select<V extends string>(
    ctx: DialogContext,
    options: SelectOptions<V>,
  ): Promise<Picked<V> | undefined>;
  /** The checked options; undefined when cancelled. */
  multiSelect<V extends string>(
    ctx: DialogContext,
    options: SelectOptions<V>,
  ): Promise<MultiPicked<V> | undefined>;
  /** Whether the user said yes; false when cancelled. */
  confirm(ctx: DialogContext, options: DialogOptions): Promise<boolean>;
  /** The line the user typed; undefined when cancelled. */
  input(ctx: DialogContext, options: InputOptions): Promise<string | undefined>;
  /** The text from Pi's multi-line editor; undefined when cancelled. */
  editor(
    ctx: DialogContext,
    options: EditorOptions,
  ): Promise<string | undefined>;
  /** An answer per step, in step order; undefined when cancelled. */
  wizard(
    ctx: DialogContext,
    options: WizardOptions,
  ): Promise<Array<WizardAnswer> | undefined>;
}

function otherSpec(
  other: OtherOption | undefined,
): { label: string; prompt: string } | undefined {
  return other === undefined
    ? undefined
    : {
        label: other.label ?? OTHER_LABEL,
        prompt: other.prompt ?? OTHER_PROMPT,
      };
}

function picked<V extends string>(
  options: ReadonlyArray<Choice<V>>,
  result: ListResult | undefined,
): Picked<V> | undefined {
  if (result?.other !== undefined) {
    return { other: result.other };
  }
  const option = result && options[result.indices[0] ?? -1];
  return option && { value: option.value };
}

function multiPicked<V extends string>(
  options: ReadonlyArray<Choice<V>>,
  result: ListResult,
): MultiPicked<V> {
  const values = result.indices.flatMap((index) => {
    const option = options[index];
    return option ? [option.value] : [];
  });
  return result.other === undefined
    ? { values }
    : { values, other: result.other };
}

function showList(
  ui: ExtensionUIContext,
  options: DialogOptions,
  items: ReadonlyArray<ListItem>,
  multiple: boolean,
  other?: { label: string; prompt: string },
): Promise<Shown<ListResult> | undefined> {
  return show<ListResult>(
    ui,
    { signal: options.signal, blocked: options.title },
    (tui, theme, keybindings, finish) =>
      new DialogComponent(
        new Panel(theme, options.title, options.body),
        new ListView({
          items,
          multiple,
          other,
          theme,
          keybindings,
          onDone: finish,
        }),
        () => {
          tui.requestRender();
        },
      ),
  );
}

function wizardSpec(step: WizardStep): WizardStepSpec {
  return step.kind === 'input'
    ? {
        kind: 'text',
        title: step.title,
        prompt: step.prompt,
        placeholder: step.placeholder,
      }
    : {
        kind: 'list',
        title: step.title,
        prompt: step.prompt,
        items: step.options,
        multiple: step.kind === 'multiSelect',
        other: otherSpec(step.other),
      };
}

function wizardAnswer(step: WizardStep, answer: StepAnswer): WizardAnswer {
  if ('text' in answer || step.kind === 'input') {
    return 'text' in answer ? answer : { text: '' };
  }
  if (step.kind === 'multiSelect') {
    return multiPicked(step.options, answer.list);
  }
  // A one-choice list always ends with a picked row or the user's own answer.
  return picked(step.options, answer.list) ?? { other: '' };
}

/** The wizard with built-in dialogs: one step after another, then a confirmation of the answers. */
async function wizardFallback(
  ui: ExtensionUIContext,
  options: WizardOptions,
  specs: ReadonlyArray<WizardStepSpec>,
): Promise<Array<StepAnswer> | undefined> {
  const answers: Array<StepAnswer> = [];
  for (const spec of specs) {
    const title = withBody(`${options.title}: ${spec.title}`, spec.prompt);
    if (spec.kind === 'text') {
      const text = await ui.input(title, spec.placeholder, {
        signal: options.signal,
      });
      if (text === undefined) {
        return undefined;
      }
      answers.push({ text });
    } else {
      const list = {
        title,
        items: spec.items,
        other: spec.other,
        signal: options.signal,
      };
      const result = spec.multiple
        ? await multiSelectFallback(ui, list)
        : await selectFallback(ui, list);
      if (result === undefined) {
        return undefined;
      }
      answers.push({ list: result });
    }
  }
  const review = specs
    .map((spec, index) => {
      const answer = answers[index];
      return answer ? `${spec.title}: ${summary(spec, answer)}` : '';
    })
    .join('\n');
  const submit = await ui.confirm(SUBMIT_TITLE, review, {
    signal: options.signal,
  });
  return submit ? answers : undefined;
}

/** The dialogs of one extension; `source` names it in each User wait announcement. */
export function createDialogs(
  pi: Pick<ExtensionAPI, 'events'>,
  source: string,
): Dialogs {
  const announce = (options: {
    title: string;
    summary?: string | undefined;
  }) => {
    const wait: UserWait = {
      source,
      summary: options.summary ?? options.title,
    };
    pi.events.emit(USER_WAIT_EVENT, wait);
  };

  return {
    async select(ctx, options) {
      announce(options);
      const other = otherSpec(options.other);
      const shown = await showList(
        ctx.ui,
        options,
        options.options,
        false,
        other,
      );
      const result = shown
        ? shown.result
        : await selectFallback(ctx.ui, {
            title: withBody(options.title, options.body),
            items: options.options,
            other,
            signal: options.signal,
          });
      return picked(options.options, result);
    },

    async multiSelect(ctx, options) {
      announce(options);
      const other = otherSpec(options.other);
      const shown = await showList(
        ctx.ui,
        options,
        options.options,
        true,
        other,
      );
      const result = shown
        ? shown.result
        : await multiSelectFallback(ctx.ui, {
            title: withBody(options.title, options.body),
            items: options.options,
            other,
            signal: options.signal,
          });
      return result && multiPicked(options.options, result);
    },

    async confirm(ctx, options) {
      announce(options);
      const shown = await showList(
        ctx.ui,
        options,
        [{ label: 'Yes' }, { label: 'No' }],
        false,
      );
      if (shown) {
        return shown.result?.indices[0] === 0;
      }
      return ctx.ui.confirm(options.title, options.body ?? '', {
        signal: options.signal,
      });
    },

    async input(ctx, options) {
      announce(options);
      const shown = await show<string>(
        ctx.ui,
        { signal: options.signal, blocked: options.title },
        (tui, theme, _keybindings, finish) =>
          new DialogComponent(
            new Panel(theme, options.title, options.body),
            new TextView({
              theme,
              placeholder: options.placeholder,
              onDone: finish,
            }),
            () => {
              tui.requestRender();
            },
          ),
      );
      return shown
        ? shown.result
        : ctx.ui.input(
            withBody(options.title, options.body),
            options.placeholder,
            { signal: options.signal },
          );
    },

    async editor(ctx, options) {
      announce(options);
      return ctx.ui.editor(
        withBody(options.title, options.body),
        options.prefill,
      );
    },

    async wizard(ctx, options) {
      announce(options);
      const specs = options.steps.map(wizardSpec);
      const shown = await show<Array<StepAnswer>>(
        ctx.ui,
        { signal: options.signal, blocked: options.title },
        (tui, theme, keybindings, finish) =>
          new DialogComponent(
            new Panel(theme, options.title, options.body),
            new WizardView({
              steps: specs,
              theme,
              keybindings,
              onDone: finish,
            }),
            () => {
              tui.requestRender();
            },
          ),
      );
      const answers = shown
        ? shown.result
        : await wizardFallback(ctx.ui, options, specs);
      return answers?.flatMap((answer, index) => {
        const step = options.steps[index];
        return step ? [wizardAnswer(step, answer)] : [];
      });
    },
  };
}
