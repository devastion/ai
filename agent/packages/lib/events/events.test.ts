import { describe, expect, it } from 'vitest';

import { SSH_STATUS_EVENT, SSH_STATUS_REQUEST_EVENT } from './index.ts';

describe('event channels', () => {
  it('keeps the versioned wire names', () => {
    expect(SSH_STATUS_EVENT).toBe('ssh/status/v1');
    expect(SSH_STATUS_REQUEST_EVENT).toBe('ssh/status/request/v1');
  });
});
