import { logError } from './log.js';
import { text } from './format.js';
import type { RpcProcess, UiRequest } from './rpc.js';
import { askMultiline, webPanelEnabled } from './webpanel.js';

export interface AskSpec {
  placeholder: string;
  choices?: Array<string>;
  prefill?: string;
  timeoutMs?: number;
}

const DIALOG_METHODS = new Set(['select', 'confirm', 'input', 'editor']);

export function askText(spec: AskSpec): Promise<string | null> {
  if (
    webPanelEnabled() &&
    spec.choices === undefined &&
    spec.timeoutMs === undefined
  ) {
    return askMultiline(spec);
  }
  return ask(spec);
}

let dialogTail: Promise<void> = Promise.resolve();
let openAsk: { cancel: () => void } | null = null;

export function queueDialog(process: RpcProcess, request: UiRequest): void {
  if (!DIALOG_METHODS.has(request.method)) {
    return;
  }
  dialogTail = dialogTail.then(() => dialog(process, request)).catch(logError);
}

async function dialog(process: RpcProcess, request: UiRequest): Promise<void> {
  const timeoutMs =
    typeof request.timeout === 'number' ? request.timeout : undefined;
  if (request.method === 'confirm') {
    const answer = await ask({
      placeholder: `${text(request.title)} ${text(request.message)}`,
      choices: ['Yes', 'No'],
      timeoutMs,
    });
    process.answer(
      request.id,
      answer === null ? { cancelled: true } : { confirmed: answer === 'Yes' },
    );
    return;
  }
  const options = Array.isArray(request.options)
    ? request.options.flatMap((option) =>
        typeof option === 'string' ? [option] : [],
      )
    : undefined;
  const spec: AskSpec = {
    placeholder: text(request.title),
    choices: request.method === 'select' ? options : undefined,
    prefill: request.method === 'editor' ? text(request.prefill) : undefined,
    timeoutMs,
  };
  const value =
    request.method === 'editor' ? await askText(spec) : await ask(spec);
  process.answer(request.id, value === null ? { cancelled: true } : { value });
}

export function ask(spec: AskSpec): Promise<string | null> {
  return new Promise((resolve) => {
    openAsk?.cancel();
    const chooser = hs.chooser.create();
    let timer: HSTimer | null = null;
    let finished = false;
    const finish = (value: string | null): void => {
      if (finished) {
        return;
      }
      finished = true;
      timer?.stop();
      if (openAsk === current) {
        openAsk = null;
      }
      chooser.hide();
      resolve(value);
    };
    const current = { cancel: () => finish(null) };
    openAsk = current;
    chooser.placeholder = spec.placeholder;
    chooser.onSelect = (item) => {
      finish(item?.text ?? null);
    };
    chooser.onHide = () => {
      finish(null);
    };
    chooser.setChoices(
      spec.choices === undefined
        ? (query) =>
            query === '' ? [] : [{ text: query, subText: 'Return sends' }]
        : spec.choices.map((choice) => ({ text: choice })),
    );
    if (spec.prefill !== undefined) {
      chooser.query = spec.prefill;
      chooser.refreshChoices();
    }
    chooser.show();
    if (spec.timeoutMs !== undefined) {
      timer = hs.timer.doAfter(spec.timeoutMs / 1000, () => {
        finish(null);
      });
    }
  });
}
