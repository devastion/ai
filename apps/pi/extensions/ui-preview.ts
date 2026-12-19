import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { Component } from '@earendil-works/pi-tui';

import { frame, frameRows, innerWidth } from '../lib/ui/frame.ts';
import { samples } from '../lib/ui/gallery.ts';
import { hintText } from '../lib/ui/key-hints.ts';
import type { KeyHint } from '../lib/ui/key-hints.ts';
import { overlay } from '../lib/ui/overlay.ts';
import { toast } from '../lib/ui/toast.ts';
import { glyphs, glyphSetNames, withGlyphs } from '../lib/ui/tokens.ts';
import type { GlyphSet } from '../lib/ui/tokens.ts';

const widths = [40, 80, 120, 160];
const names = [...new Set(samples.map(({ name }) => name))];

export default function uiPreview(pi: ExtensionAPI): void {
  pi.registerCommand('ui-preview', {
    description:
      'Preview shared terminal UI components at common widths and states',
    async handler(_args, ctx) {
      if (ctx.mode !== 'tui') {
        toast(ctx, '/ui-preview requires the interactive TUI.', 'warning');
        return;
      }
      await overlay<void>(
        ctx,
        {
          size: { width: '94%', height: 90, anchor: 'center' },
          fallback: undefined,
        },
        ({ theme, keys, tui, rows, redraw }, done) => {
          let nameIndex = 0;
          let stateIndex = 0;
          let widthIndex = 1;
          let set: GlyphSet = glyphs().set;

          let interacting = false;
          let component: Component | undefined;
          const states = () =>
            samples.filter(({ name }) => name === names[nameIndex]);
          const current = () => {
            const sample = states()[stateIndex];
            component ??= sample?.build({
              theme,
              keys,
              tui,
              rows: () => Math.max(1, rows() - frameRows),
              redraw,
              done() {
                interacting = false;
                component = undefined;
                redraw();
              },
            });
            return { sample, component };
          };
          const show = (name: number, state: number) => {
            nameIndex = (name + names.length) % names.length;
            stateIndex = state % Math.max(1, states().length);
            component = undefined;
          };
          return {
            capturesViewportInput: true,
            render(width) {
              return withGlyphs(set, () => {
                const { sample, component: view } = current();
                const inner = innerWidth(width);
                const target = Math.max(
                  20,
                  Math.min(widths[widthIndex] ?? inner, inner),
                );
                const g = glyphs();
                const hints: ReadonlyArray<KeyHint> = interacting
                  ? [{ text: 'keys go to the sample until it closes' }]
                  : [
                      {
                        binding: ['tui.select.up', 'tui.select.down'],
                        action: 'component',
                      },
                      { key: 's', action: 'state' },
                      { key: 'h/l', action: 'width' },
                      { key: 'g', action: 'glyphs' },
                      ...(view?.handleInput
                        ? [
                            {
                              binding: 'tui.select.confirm',
                              action: 'interact',
                              priority: 1,
                            } as const,
                          ]
                        : []),
                      {
                        binding: 'tui.select.cancel',
                        action: 'close',
                        priority: 2,
                      },
                    ];
                return frame(
                  theme,
                  width,
                  (view?.render(target) ?? []).slice(
                    0,
                    Math.max(1, rows() - frameRows),
                  ),
                  {
                    title: `${sample?.name ?? 'UI'} ${g.dot} ${sample?.state ?? ''}`,
                    badge: `${target} cols ${g.dot} ${set} ${g.dot} ${nameIndex + 1} / ${names.length}`,
                    footer: (room) => hintText(keys, hints, room, theme),
                  },
                );
              });
            },
            invalidate() {
              component?.invalidate();
            },
            handleInput(data: string) {
              withGlyphs(set, () => {
                if (interacting) {
                  current().component?.handleInput?.(data);
                  redraw();
                  return;
                }
                if (keys.matches(data, 'tui.select.cancel')) {
                  done();
                  return;
                }
                if (keys.matches(data, 'tui.select.up')) {
                  show(nameIndex - 1, 0);
                } else if (keys.matches(data, 'tui.select.down')) {
                  show(nameIndex + 1, 0);
                } else if (data === 's') {
                  show(nameIndex, stateIndex + 1);
                } else if (data === 'g') {
                  set =
                    glyphSetNames[
                      (glyphSetNames.indexOf(set) + 1) % glyphSetNames.length
                    ] ?? set;
                  component = undefined;
                } else if (data === 'h') {
                  widthIndex = Math.max(0, widthIndex - 1);
                } else if (data === 'l') {
                  widthIndex = Math.min(widths.length - 1, widthIndex + 1);
                } else if (keys.matches(data, 'tui.select.confirm')) {
                  interacting = current().component?.handleInput !== undefined;
                }
                redraw();
              });
            },
          };
        },
      );
    },
  });
}
