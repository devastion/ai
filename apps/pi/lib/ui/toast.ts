import type { ExtensionContext, Theme } from '@earendil-works/pi-coding-agent';
import { wrapTextWithAnsi } from '@earendil-works/pi-tui';
import type { Component } from '@earendil-works/pi-tui';

import { recordNotification } from '../notification-history.ts';
import { cleanText } from '../text.ts';
import { frame, frameRows, innerWidth } from './frame.ts';
import { hud } from './overlay.ts';
import { styles } from './style.ts';
import type { Tone } from './style.ts';
import { glyphs } from './tokens.ts';

export type NoticeLevel = 'info' | 'warning' | 'error';

const minimumColumns = 60;
const maxHeight = 35;

const durations: Readonly<Record<NoticeLevel, number>> = {
  info: 2800,
  warning: 5000,
  error: 8000,
};
const tones: Readonly<Record<NoticeLevel, Tone>> = {
  info: 'accent',
  warning: 'warning',
  error: 'error',
};

export interface Notice {
  message: string;
  level: NoticeLevel;
  timer?: ReturnType<typeof setTimeout>;
}

interface Board {
  notices: Array<Notice>;
  columns: () => number;
  redraw: () => void;
  close: () => void;
}

let board: Board | undefined;

function post(target: Board, notice: Notice): void {
  target.notices.push(notice);
  notice.timer = setTimeout(() => {
    target.notices.splice(target.notices.indexOf(notice), 1);
    if (target.notices.length) {
      target.redraw();
    } else {
      target.close();
    }
  }, durations[notice.level]);
  target.redraw();
}

export function noticeBlock(
  theme: Theme,
  width: number,
  { message, level }: Notice,
  room: number,
): Array<string> {
  const bodyRoom = room - frameRows;
  if (bodyRoom < 1) {
    return [];
  }
  const g = glyphs();

  const lines = wrapTextWithAnsi(
    cleanText(message).replaceAll('\t', '    '),
    Math.max(1, innerWidth(width)),
  );

  const shown =
    lines.length > bodyRoom
      ? [
          ...lines.slice(0, bodyRoom - 1),
          styles(theme).meta(
            `${g.ellipsis} ${lines.length - bodyRoom + 1} more lines`,
          ),
        ]
      : lines;
  const title = {
    info: `${g.check} Notice`,
    warning: `${g.alert} Warning`,
    error: `${g.cross} Error`,
  }[level];
  return frame(theme, width, shown, { title, tone: tones[level] });
}

export function toast(
  ctx: ExtensionContext,
  message: string,
  level: NoticeLevel = 'info',
): void {
  recordNotification(message, level);
  if (!ctx.hasUI) {
    process.stderr.write(`${message}\n`);
    return;
  }
  if (ctx.mode !== 'tui' || (board && board.columns() < minimumColumns)) {
    ctx.ui.notify(message, level);
    return;
  }
  if (board) {
    post(board, { message, level });
    return;
  }

  const current: Board = {
    notices: [],
    columns: () => minimumColumns,
    redraw() {},
    close() {},
  };
  board = current;
  post(current, { message, level });
  current.close = hud(
    ctx,
    {
      width: '35%',
      minWidth: 28,
      height: maxHeight,
      anchor: 'top-right',
      visible: (columns) => columns >= minimumColumns,
      closed() {
        for (const { timer } of current.notices.splice(0)) {
          clearTimeout(timer);
        }
        if (board === current) {
          board = undefined;
        }
      },
    },
    ({ theme, rows, terminal, redraw }, close) => {
      const empty: Component = { render: () => [], invalidate() {} };
      if (terminal().columns < minimumColumns) {
        queueMicrotask(() => {
          const pending = current.notices.splice(0);
          close();
          for (const notice of pending) {
            clearTimeout(notice.timer);
            ctx.ui.notify(notice.message, notice.level);
          }
        });
        return empty;
      }
      current.columns = () => terminal().columns;
      current.redraw = redraw;
      return {
        render(width) {
          let room = Math.max(frameRows + 1, rows());
          const blocks: Array<Array<string>> = [];
          for (const notice of current.notices.toReversed()) {
            const block = noticeBlock(theme, width, notice, room);
            if (!block.length) {
              break;
            }
            blocks.unshift(block);
            room -= block.length;
          }
          return blocks.flat();
        },
        invalidate() {},
      };
    },
  );
}
