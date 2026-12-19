import type { ExtensionContext, Theme } from '@earendil-works/pi-coding-agent';
import type {
  Component,
  KeybindingsManager,
  TUI,
} from '@earendil-works/pi-tui';

import { ChoiceDialog } from './choice-dialog.ts';
import type { ChoiceResult } from './choice-dialog.ts';
import { displayLabel } from './display-label.ts';
import type { KeyHint } from './key-hints.ts';
import { overlay, overlaySizes } from './overlay.ts';

export interface FlowQuestion {
  question: string;
  options: ReadonlyArray<string>;
}

interface QuestionFlowOptions {
  questions: ReadonlyArray<FlowQuestion>;
  theme: Theme;
  keys: KeybindingsManager;
  tui: TUI;

  height: () => number;
  done: (picked: Array<number> | undefined) => void;
  redraw: () => void;
}

const backHint: KeyHint = {
  binding: 'tui.editor.cursorLeft',
  action: 'back',
  priority: 1,
};

// Steps through the questions in order, then reviews them; any answer can be changed before submitting.
export class QuestionFlow implements Component {
  readonly capturesViewportInput = true;
  private readonly options: QuestionFlowOptions;
  private readonly picked: Array<number>;
  private step = 0;
  private dialog: ChoiceDialog;

  constructor(options: QuestionFlowOptions) {
    this.options = options;
    this.picked = options.questions.map(() => 0);
    this.dialog = this.open();
  }

  private get review(): boolean {
    return this.step === this.options.questions.length;
  }

  private open(): ChoiceDialog {
    const { questions, theme, keys, tui, height, redraw } = this.options;
    const review = this.review;
    const choices = review
      ? [
          ...questions.map(
            ({ question, options }, index) =>
              `${displayLabel(question)}: ${displayLabel(options[this.picked[index] ?? 0] ?? '')}`,
          ),
          'Submit answers',
        ]
      : (questions[this.step]?.options ?? []);
    const current = questions[this.step];
    return new ChoiceDialog({
      title: review
        ? 'Review your answers'
        : `Question ${this.step + 1} of ${questions.length}\n${current?.question ?? ''}`,
      choices,
      multiple: false,
      freeform: false,
      initial: this.picked[this.step] ?? (review ? choices.length - 1 : 0),
      extraHints: !review && this.step > 0 ? [backHint] : [],
      theme,
      keys,
      tui,
      height,
      done: (result) => this.advance(result),
      redraw,
    });
  }

  private advance(result: ChoiceResult): void {
    const { questions, done, redraw } = this.options;
    if (result.kind !== 'choice') {
      done(undefined);
      return;
    }
    const value = result.values[0];
    if (value === undefined) {
      return;
    }
    if (this.review) {
      if (value === questions.length) {
        done(this.picked);
        return;
      }
      this.step = value;
    } else {
      this.picked[this.step] = value;
      this.step++;
    }
    this.dialog = this.open();
    redraw();
  }

  invalidate(): void {
    this.dialog.invalidate();
  }

  render(width: number): ReadonlyArray<string> {
    return this.dialog.render(width);
  }

  handleInput(data: string): void {
    const { keys, redraw } = this.options;
    if (
      !this.review &&
      this.step > 0 &&
      keys.matches(data, 'tui.editor.cursorLeft')
    ) {
      this.step--;
      this.dialog = this.open();
      redraw();
      return;
    }
    this.dialog.handleInput(data);
  }
}

export function questionFlow(
  ctx: ExtensionContext,
  questions: ReadonlyArray<FlowQuestion>,
  signal?: AbortSignal,
): Promise<Array<number> | undefined> {
  return overlay<Array<number> | undefined>(
    ctx,
    {
      size: overlaySizes.dialog,
      fallback: undefined,
      signal,
      blocked: {
        kind: 'question',
        message: displayLabel(questions[0]?.question ?? 'Questions'),
      },
    },
    ({ theme, keys, tui, rows, redraw }, done) =>
      new QuestionFlow({
        questions,
        theme,
        keys,
        tui,
        height: rows,
        done,
        redraw,
      }),
  );
}
