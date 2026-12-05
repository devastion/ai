import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import type { TUI } from '@earendil-works/pi-tui';

import { FOCUS_DISABLE, FOCUS_ENABLE, parseFocus } from './focus.ts';

const WIDGET_ID = 'notify:terminal';

/** The extension's handle on the terminal: raw writes and the focus state. */
export class TerminalLink {
  /** `undefined` while unknown. */
  public focused: boolean | undefined = undefined;
  private tui: TUI | undefined = undefined;
  private focusReporting = false;
  private stopInput: (() => void) | undefined = undefined;

  /**
   * Pi gives an extension no handle on the terminal, except through a component factory. A
   * widget below the editor renders zero lines, so it adds nothing to the screen (checked in
   * pi-coding-agent 1.7.0: `renderWidgetContainer` adds a spacer only for widgets above the
   * editor). Its factory receives the TUI, whose `terminal.write` writes in step with the frame.
   */
  public attach(ctx: ExtensionContext, trackFocus: boolean): void {
    ctx.ui.setWidget(
      WIDGET_ID,
      (tui) => {
        this.tui = tui;
        return {
          render: () => [],
          invalidate: () => {
            // Nothing is cached.
          },
        };
      },
      { placement: 'belowEditor' },
    );
    if (trackFocus) {
      this.trackFocus(ctx);
    }
  }

  private trackFocus(ctx: ExtensionContext): void {
    this.stopInput = ctx.ui.onTerminalInput((data) => {
      const focus = parseFocus(data);
      if (focus === undefined) {
        return {};
      }
      this.focused = focus;
      return { consume: true };
    });
    // Fullscreen mode enables mode 1004 itself and consumes the reports before this listener
    // runs (see focus.ts), so focus stays unknown there.
    if (this.tui?.mode === 'regular') {
      this.tui.terminal.write(FOCUS_ENABLE);
      this.focusReporting = true;
    }
  }

  public detach(ctx: ExtensionContext): void {
    if (this.focusReporting) {
      this.tui?.terminal.write(FOCUS_DISABLE);
      this.focusReporting = false;
    }
    this.stopInput?.();
    this.stopInput = undefined;
    if (this.tui !== undefined) {
      ctx.ui.setWidget(WIDGET_ID, undefined);
    }
    this.tui = undefined;
    this.focused = undefined;
  }

  /** Writes nothing when the terminal is not captured; stdout is never a fallback. */
  public write(data: string): boolean {
    if (this.tui === undefined) {
      return false;
    }
    this.tui.terminal.write(data);
    return true;
  }
}
