// Several questions in one dialog: a tab per question and a last tab to review the answers and submit them.
import { matchesKey } from '@earendil-works/pi-tui';
import type { KeybindingsManager } from '@earendil-works/pi-tui';
import { keyHints } from './display.ts';
import type { UiTheme } from './display.ts';
import { typed } from './keys.ts';
import { ListView } from './list-view.ts';
import type { ListItem, ListResult } from './list-view.ts';
import type { View } from './panel.ts';
import { TextView } from './text-view.ts';

export type WizardStepSpec =
  | {
      kind: 'list';
      title: string;
      prompt: string;
      items: ReadonlyArray<ListItem>;
      multiple: boolean;
      other?: { label: string; prompt: string } | undefined;
    }
  | {
      kind: 'text';
      title: string;
      prompt: string;
      placeholder?: string | undefined;
    };

export type StepAnswer = { list: ListResult } | { text: string };

export interface WizardViewOptions {
  steps: ReadonlyArray<WizardStepSpec>;
  theme: UiTheme;
  keybindings: KeybindingsManager;
  /** Called once with an answer per step, or undefined when the user cancels. */
  onDone(answers: Array<StepAnswer> | undefined): void;
}

export class WizardView implements View {
  readonly #options: WizardViewOptions;
  readonly #views: Array<ListView | TextView>;
  readonly #answers: Array<StepAnswer | undefined>;
  #tab = 0;
  #focused = false;

  constructor(options: WizardViewOptions) {
    this.#options = options;
    this.#answers = options.steps.map(() => undefined);
    this.#views = options.steps.map((step, index) =>
      step.kind === 'list'
        ? new ListView({
            items: step.items,
            multiple: step.multiple,
            other: step.other,
            theme: options.theme,
            keybindings: options.keybindings,
            onDone: (result) => {
              this.#answer(index, result && { list: result });
            },
          })
        : new TextView({
            theme: options.theme,
            placeholder: step.placeholder,
            onDone: (text) => {
              this.#answer(index, text === undefined ? undefined : { text });
            },
          }),
    );
  }

  get focused(): boolean {
    return this.#focused;
  }

  set focused(value: boolean) {
    this.#focused = value;
    this.#views.forEach((view, index) => {
      view.focused = value && index === this.#tab;
    });
  }

  /** The review tab comes after the last question. */
  get #reviewing(): boolean {
    return this.#tab === this.#views.length;
  }

  #answer(index: number, answer: StepAnswer | undefined): void {
    if (answer === undefined) {
      this.#options.onDone(undefined);
      return;
    }
    this.#answers[index] = answer;
    const next = this.#answers.findIndex(
      (candidate, at) => at > index && candidate === undefined,
    );
    this.#goTo(next === -1 ? this.#views.length : next);
  }

  #goTo(tab: number): void {
    const tabs = this.#views.length + 1;
    this.#tab = (tab + tabs) % tabs;
    this.focused = this.#focused;
  }

  handleInput(data: string): void {
    const view = this.#views[this.#tab];
    const typing = view?.editing === true;
    const key = typed(data);
    if (
      matchesKey(data, 'tab') ||
      (!typing && (matchesKey(data, 'right') || key === 'l'))
    ) {
      this.#goTo(this.#tab + 1);
    } else if (
      matchesKey(data, 'shift+tab') ||
      (!typing && (matchesKey(data, 'left') || key === 'h'))
    ) {
      this.#goTo(this.#tab - 1);
    } else if (view !== undefined) {
      view.handleInput(data);
    } else if (this.#options.keybindings.matches(data, 'tui.select.confirm')) {
      const missing = this.#answers.indexOf(undefined);
      if (missing === -1) {
        this.#options.onDone(this.#answers.filter((a) => a !== undefined));
      } else {
        this.#goTo(missing);
      }
    } else if (this.#options.keybindings.matches(data, 'tui.select.cancel')) {
      this.#options.onDone(undefined);
    }
  }

  render(width: number): Array<string> {
    const { steps, theme } = this.#options;
    const tab = (text: string, active: boolean, color: 'success' | 'muted') =>
      active
        ? theme.bg('selectedBg', theme.fg('text', text))
        : theme.fg(color, text);
    const done = !this.#answers.includes(undefined);
    const bar = [
      ...steps.map((step, index) =>
        tab(
          ` ${this.#answers[index] ? '■' : '□'} ${step.title} `,
          index === this.#tab,
          this.#answers[index] ? 'success' : 'muted',
        ),
      ),
      tab(' ✓ Submit ', this.#reviewing, done ? 'success' : 'muted'),
    ].join(' ');
    const view = this.#views[this.#tab];
    const step = steps[this.#tab];
    if (view === undefined || step === undefined) {
      return [bar, '', ...this.#review()];
    }
    return [bar, '', theme.fg('text', step.prompt), '', ...view.render(width)];
  }

  #review(): Array<string> {
    const { steps, theme } = this.#options;
    const lines = steps.map((step, index) => {
      const answer = this.#answers[index];
      return `${theme.fg('muted', `${step.title}: `)}${
        answer === undefined
          ? theme.fg('warning', 'unanswered')
          : theme.fg('text', summary(step, answer))
      }`;
    });
    return lines;
  }

  hints(): string {
    const { theme } = this.#options;
    const view = this.#views[this.#tab];
    const tabs = keyHints(theme, [
      { keys: 'tab/shift+tab', label: 'question' },
    ]);
    return view === undefined
      ? `${tabs}  ${keyHints(theme, [
          { binding: 'tui.select.confirm', label: 'submit' },
          { binding: 'tui.select.cancel', label: 'cancel' },
        ])}`
      : `${tabs}  ${view.hints()}`;
  }
}

/** An answer as one line, for the review. */
export function summary(step: WizardStepSpec, answer: StepAnswer): string {
  if ('text' in answer) {
    return answer.text;
  }
  const items = step.kind === 'list' ? step.items : [];
  const picked = answer.list.indices.map((index) => items[index]?.label ?? '');
  if (answer.list.other !== undefined) {
    picked.push(answer.list.other);
  }
  return picked.length === 0 ? '(none)' : picked.join(', ');
}
