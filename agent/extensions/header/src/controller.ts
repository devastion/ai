/* oxlint-disable typescript/prefer-readonly-parameter-types -- pi's extension API and context types are mutable platform types */
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { DetectDeps } from './detect/deps.ts';
import { editorFromEnv } from './detect/editor.ts';
import { detectOs } from './detect/os.ts';
import { detectPiBolt } from './detect/pibolt.ts';
import { createHeader } from './header.ts';
import { parseSshStatus, SSH_STATUS_EVENT, SSH_STATUS_REQUEST_EVENT } from './ssh.ts';
import { Store } from './store.ts';
import type { HeaderState, Part } from './store.ts';

export type Deps = {
  /** Version shown in the info line; `undefined` shows `agent` alone. */
  readonly version: string | undefined;
  /** Builds the detector dependencies around the session's `pi.exec`. */
  readonly detectDeps: (pi: ExtensionAPI) => DetectDeps;
};

/**
 * Owns the header's lifecycle. Every start and stop bumps `generation`, and any result tagged
 * with an older generation is dropped.
 */
export class Controller {
  private readonly store = new Store();
  private generation = 0;
  private unsubscribeSsh: (() => void) | undefined;
  private installed = false;
  private detecting = false;

  private readonly pi: ExtensionAPI;
  private readonly deps: Deps;

  public constructor(pi: ExtensionAPI, deps: Deps) {
    this.pi = pi;
    this.deps = deps;
  }

  public start(ctx: ExtensionContext): void {
    if (ctx.mode !== 'tui') {
      return;
    }
    const tag = this.begin();
    this.install(ctx);
    // The ssh extension answers a request by publishing its status. No answer: detect now.
    this.pi.events.emit(SSH_STATUS_REQUEST_EVENT, {});
    if (this.store.state.ssh === 'unknown') {
      this.detect(tag);
    }
  }

  /** Starts a new generation with a clean store and a fresh SSH subscription. */
  private begin(): number {
    this.generation += 1;
    this.detecting = false;
    this.unsubscribeSsh?.();
    this.store.reset();
    this.listenToSsh(this.generation);
    return this.generation;
  }

  private listenToSsh(tag: number): void {
    this.unsubscribeSsh = this.pi.events.on(SSH_STATUS_EVENT, (payload) => {
      this.onSsh(tag, payload);
    });
  }

  private install(ctx: ExtensionContext): void {
    const { version } = this.deps;
    ctx.ui.setHeader((tui, theme) =>
      createHeader({
        store: this.store,
        theme,
        version,
        requestRender: () => {
          tui.requestRender();
        },
      }),
    );
    this.installed = true;
  }

  public stop(ctx: ExtensionContext): void {
    this.generation += 1;
    this.unsubscribeSsh?.();
    this.unsubscribeSsh = undefined;
    if (this.installed) {
      this.installed = false;
      ctx.ui.setHeader(undefined);
    }
  }

  private onSsh(tag: number, payload: unknown): void {
    const status = parseSshStatus(payload);
    if (status === undefined || tag !== this.generation) {
      return;
    }
    this.store.update({ ssh: status.active ? 'active' : 'inactive' });
    if (!status.active) {
      this.detect(tag);
    }
  }

  /** Starts the three detectors once per generation. They run in the background, never awaited. */
  private detect(tag: number): void {
    if (this.detecting) {
      return;
    }
    this.detecting = true;
    const deps = this.deps.detectDeps(this.pi);
    this.run(tag, 'os', detectOs(deps));
    this.run(tag, 'piBolt', detectPiBolt(deps));
    this.run(tag, 'editor', Promise.resolve(editorFromEnv(deps.env)));
  }

  private run(
    tag: number,
    key: 'os' | 'editor' | 'piBolt',
    pending: Promise<Part | undefined>,
  ): void {
    // oxlint-disable-next-line no-void -- fire and forget: detection must not delay startup
    void this.settle(tag, key, pending);
  }

  private async settle(
    tag: number,
    key: keyof Pick<HeaderState, 'os' | 'editor' | 'piBolt'>,
    pending: Promise<Part | undefined>,
  ): Promise<void> {
    const part = await pending.catch((): undefined => undefined);
    if (tag === this.generation) {
      this.store.update({ [key]: part });
    }
  }
}
