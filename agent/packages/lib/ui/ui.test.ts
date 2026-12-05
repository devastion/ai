import { afterEach, describe, expect, it, vi } from 'vitest';

import { warnUser } from './index.ts';

describe('warnUser', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('notifies through the UI when there is one', () => {
    const messages: string[] = [];
    const error = vi.spyOn(console, 'error').mockReturnValue();
    warnUser(
      {
        hasUI: true,
        ui: {
          notify: (message, type) => {
            messages.push(`${type}: ${message}`);
          },
        },
      },
      'careful',
    );

    expect(messages).toStrictEqual(['warning: careful']);
    expect(error).not.toHaveBeenCalled();
  });

  it('writes to stderr without a UI', () => {
    const messages: string[] = [];
    const error = vi.spyOn(console, 'error').mockReturnValue();
    warnUser(
      {
        hasUI: false,
        ui: {
          notify: (message) => {
            messages.push(message);
          },
        },
      },
      'careful',
    );

    expect(error).toHaveBeenCalledWith('careful');
    expect(messages).toStrictEqual([]);
  });
});
