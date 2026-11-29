import { createFakePiCore } from '@devastion/pi-lib/testing';
import type { MarkdownTransformer, MarkdownTransformerOptions } from '@earendil-works/pi-coding-agent';

import { createSwatches, defaultDeps } from '../src/index.ts';
import type { Deps } from '../src/index.ts';

type Registration = { transformer: MarkdownTransformer; options: MarkdownTransformerOptions | undefined };

export type FakePi = {
  readonly registrations: Registration[];
  /** Runs the registered transformer, as pi does for one message. */
  readonly transform: (markdown: string, isStreaming?: boolean) => string;
};

export function createFakePi(deps: Partial<Deps> = {}): FakePi {
  const registrations: Registration[] = [];
  const core = createFakePiCore({
    api: {
      registerMarkdownTransformer: (transformer: MarkdownTransformer, options?: MarkdownTransformerOptions) => {
        registrations.push({ transformer, options });
      },
    },
  });
  createSwatches(core.api, { ...defaultDeps(), ...deps });
  return {
    registrations,
    transform: (markdown, isStreaming = false) => {
      const [first] = registrations;
      if (first === undefined) {
        throw new Error('no transformer registered');
      }
      return first.transformer(markdown, { messageType: 'assistant', isStreaming, availableWidth: 80 });
    },
  };
}
