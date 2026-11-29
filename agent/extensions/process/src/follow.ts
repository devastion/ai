import {
  GUARD_SUPPORT_EVENT,
  GUARD_SUPPORT_REQUEST_EVENT,
  SSH_STATUS_EVENT,
  SSH_STATUS_REQUEST_EVENT,
  parseGuardSupport,
  parseSshStatus,
} from '@devastion/pi-lib';
import type { SshStatus } from '@devastion/pi-lib';
import type { EventBus } from '@earendil-works/pi-coding-agent';

import { TOOL_NAME } from './tool.ts';

export const GUARD_MISSING = 'process needs guard support for the process tool';

/** What the tool depends on: `guard` inspecting its commands, and no active ssh remote. */
export class Environment {
  public guardReady = false;
  public ssh: SshStatus = { active: false };

  /** Asks for the guard answer and the ssh status. Returns the unsubscribe functions. */
  public follow(events: EventBus, onSshChange: () => void): Array<() => void> {
    this.guardReady = false;
    this.ssh = { active: false };
    const stopGuard = events.on(GUARD_SUPPORT_EVENT, (payload) => {
      if (parseGuardSupport(payload)?.shellTools.includes(TOOL_NAME) === true) {
        this.guardReady = true;
      }
    });
    const stopSsh = events.on(SSH_STATUS_EVENT, (payload) => {
      this.ssh = parseSshStatus(payload) ?? this.ssh;
      onSshChange();
    });
    // Both answer synchronously when the other extension is loaded.
    events.emit(GUARD_SUPPORT_REQUEST_EVENT, {});
    events.emit(SSH_STATUS_REQUEST_EVENT, {});
    return [stopGuard, stopSsh];
  }

  public available(): boolean {
    return this.guardReady && !this.ssh.active;
  }

  /** Why every action is refused, or `undefined`. */
  public refusal(): string | undefined {
    if (!this.guardReady) {
      return GUARD_MISSING;
    }
    return this.ssh.active
      ? `process is unavailable while ssh is active (${this.ssh.path}); use the ssh tools`
      : undefined;
  }
}
