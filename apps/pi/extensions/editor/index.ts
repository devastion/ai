import { CustomEditor } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { TuiAltScreen } from '@earendil-works/pi-tui';

import { openCommandPalette } from '../../lib/command-palette.ts';
import { isSshRouted } from '../../lib/events.ts';
import { sessionMask } from '../../lib/secrets.ts';
import {
  consumeStashedDraft,
  draftPreview,
  listStashedDrafts,
  stashDraft,
} from '../../lib/stash.ts';
import { choose } from '../../lib/ui/choose.ts';
import { displayLabel } from '../../lib/ui/display-label.ts';
import { toast } from '../../lib/ui/toast.ts';
import { ActionMenu } from './action-menu.ts';
import { actionsFor } from './actions.ts';
import { attach } from './adapter.ts';
import type { Factory, PromptEditor } from './adapter.ts';
import { cellMotion, cellsFor } from './cells.ts';
import type { Cell } from './cells.ts';
import { promptLabel } from './chrome.ts';
import { clipboard } from './clipboard.ts';
import { Registers } from './keys.ts';
import type { Register } from './keys.ts';
import { installLiveCells } from './live-cells.ts';
import { openNeovim } from './neovim.ts';
import { connectPrompt } from './prompt.ts';
import type { ReaderShortcut } from './prompt.ts';
import { connectReader, ReaderHistory } from './reader-mode.ts';
import { Reader } from './reader.ts';
import { createTranscript, messageKey } from './transcript.ts';
import type { Message, PartialTool } from './transcript.ts';

export default function editor(pi: ExtensionAPI) {
  const live = new Map<string, Message>();
  const tools = new Map<string, PartialTool>();
  const streamIds = new Set<string>();
  const histories = new Map<string | null, ReaderHistory>();
  let history = new ReaderHistory();
  let registers = new Registers();
  let branchVersion = 0;
  let editing = false;
  let restoreLiveCells: (() => void) | undefined;
  let liveTui: TuiAltScreen | undefined;
  const turnTimes = new Map<string, number>();
  let turnStartedAt: number | undefined;
  let draft:
    | {
        prompt: PromptEditor;
        factory: Factory | undefined;
        put: ReturnType<typeof connectPrompt>['put'];
      }
    | undefined;
  let overlay:
    | {
        view: Reader;
        ctx: ExtensionContext;
        close: () => void;
        transcript: ReturnType<typeof createTranscript>;
      }
    | undefined;

  function refresh() {
    if (!overlay) {
      return;
    }
    const branch = overlay.ctx.sessionManager.getBranch();
    const blocks = overlay.transcript(
      branch,
      live.values(),
      tools.values(),
      streamIds,
    );
    overlay.view.update(blocks);
  }

  async function open(
    ctx: ExtensionContext,
    shortcut: ReaderShortcut = 'gr',
    count = 1,
  ) {
    if (ctx.mode !== 'tui' || overlay || editing) {
      return;
    }
    const origin = draft;
    const before = origin?.prompt.snapshot();
    const factory = ctx.ui.getEditorComponent();
    const version = branchVersion;
    const transcript = createTranscript(sessionMask(pi.events).mask);
    const localClipboard = clipboard((message) =>
      toast(ctx, message, 'warning'),
    );
    const register = (text: string): Register => ({
      shape: 'char',
      parts: [text],
    });
    const copy = (text: string) => {
      void localClipboard.write(register(text)).then((written) => {
        if (written) {
          toast(ctx, 'Copied to clipboard', 'info');
        }
      });
    };
    const safeInsertion = (text: string) => {
      if (!before?.value.trim() && text.trimStart().startsWith('!')) {
        toast(
          ctx,
          'Use the explicit shell preparation action or copy the text.',
          'warning',
        );
        return false;
      }
      return true;
    };
    if (shortcut === 'gc' || shortcut === 'gp') {
      const blocks = transcript(
        ctx.sessionManager.getBranch(),
        live.values(),
        tools.values(),
        streamIds,
      );
      for (const block of blocks.reverse()) {
        if (!block.role) {
          continue;
        }
        const code = cellsFor(block).findLast((cell) => cell.kind === 'code');
        if (!code) {
          continue;
        }
        if (shortcut === 'gc') {
          copy(code.text);
        } else if (safeInsertion(code.text)) {
          origin?.put(register(code.text.replaceAll('\t', '    ')), false);
        }
        return;
      }
      toast(ctx, 'No code block in this branch.', 'warning');
      return;
    }
    try {
      const transfer = await ctx.ui.custom<
        { value: Register; before: boolean; count: number } | undefined
      >(
        (tui, _theme, _keybindings, done) => {
          const close = () => done(undefined);
          const view = new Reader({
            dimensions: () => Math.floor(tui.terminal.rows * 0.8),
            redraw: () => tui.requestRender(),
            close,
            interrupt: () => {
              if (ctx.isIdle()) {
                return false;
              }
              ctx.abort();
              return true;
            },
            paint: (value) => ctx.ui.theme.bg('selectedBg', value),
            theme: () => ctx.ui.theme,
            hideThinking: pi.getSettings().hideThinkingBlock ?? false,
          });
          function menu(current?: Cell) {
            view.menu = new ActionMenu({
              blocks: () => view.blocks,
              current,
              theme: () => ctx.ui.theme,
              height: () => Math.floor(tui.terminal.rows * 0.8),
              close: (target) => {
                view.menu = undefined;
                if (target) {
                  jump({ id: target.block.id, offset: target.start }, true);
                }
                tui.requestRender();
              },
              actions: {
                cwd: ctx.cwd,
                copy,
                insert: (text, mode) => {
                  if (mode && before?.value) {
                    toast(ctx, 'Clear or stash the draft first.', 'warning');
                    return;
                  }
                  if (mode === 'prepare' || safeInsertion(text)) {
                    if (mode === 'prepare' && text.includes('\t')) {
                      toast(
                        ctx,
                        'Pi expands tabs to spaces. Review the command before submitting.',
                        'warning',
                      );
                    }
                    done({
                      value: register(text.replaceAll('\t', '    ')),
                      before: false,
                      count: 1,
                    });
                  }
                },
                edit: (target) => {
                  if ('path' in target && isSshRouted(pi.events)) {
                    toast(
                      ctx,
                      'Local file opening is disabled for SSH workspaces.',
                      'warning',
                    );
                    return;
                  }
                  if (editing) {
                    return;
                  }
                  editing = true;
                  const active = () =>
                    overlay?.view === view && version === branchVersion;
                  void openNeovim(tui, ctx.cwd, target, active)
                    .catch(() => {
                      if (active()) {
                        toast(
                          ctx,
                          'Could not open Neovim. Only non-private workspace files are allowed.',
                          'warning',
                        );
                      }
                    })
                    .finally(() => {
                      editing = false;
                    });
                },
              },
            });
            tui.requestRender();
          }
          const jump = connectReader(
            view,
            history,
            registers,
            localClipboard,
            (value, beforeCursor, count) =>
              done({ value, before: beforeCursor, count }),
            menu,
          );
          overlay = { view, ctx, close, transcript };
          refresh();
          if (shortcut === 'g/') {
            view.handleInput('/');
          } else if (
            shortcut === 'gm' ||
            shortcut === 'gM' ||
            shortcut === 'ge'
          ) {
            const block = view.blocks.findLast((candidate) =>
              shortcut === 'gm'
                ? candidate.role === 'assistant'
                : shortcut === 'gM'
                  ? candidate.role === 'user'
                  : candidate.tool?.error,
            );
            if (block) {
              view.cursor({ id: block.id, offset: 0 });
            } else {
              toast(ctx, 'No matching message in this branch.', 'info');
            }
          } else if (shortcut === 'gy') {
            const block = view.blocks.findLast(
              (candidate) => candidate.role === 'assistant',
            );
            if (block) {
              copy(block.text);
            } else {
              toast(ctx, 'No assistant message in this branch.', 'info');
            }
          } else if (shortcut.startsWith('[') || shortcut.startsWith(']')) {
            const current = view.anchor;
            const target = current
              ? cellMotion(view.blocks, current, shortcut, count)
              : undefined;
            if (target) {
              view.cursor(target);
            } else {
              toast(ctx, 'No matching transcript item.', 'info');
            }
          }
          if (shortcut === 'ga') {
            menu();
          }
          if (shortcut === 'gt') {
            const tool = view.blocks.findLast((block) => block.tool);
            if (tool) {
              jump({ id: tool.id, offset: 0 });
            } else {
              toast(ctx, 'No tool call in this branch.', 'warning');
            }
          }
          return view;
        },
        {
          overlay: true,
          overlayOptions: {
            width: '94%',
            maxHeight: '80%',
            anchor: 'top-center',
            margin: 1,
          },
        },
      );
      if (transfer) {
        const current = draft?.prompt.snapshot();
        if (
          origin &&
          before &&
          draft === origin &&
          version === branchVersion &&
          origin.factory === factory &&
          factory === ctx.ui.getEditorComponent() &&
          before.value === current?.value &&
          before.offset === current.offset
        ) {
          origin.put(transfer.value, transfer.before, transfer.count);
        } else {
          toast(
            ctx,
            'The prompt changed; the yank was not inserted.',
            'warning',
          );
        }
      }
    } finally {
      overlay = undefined;
    }
  }

  function clearLive() {
    live.clear();
    tools.clear();
  }

  pi.on('message_update', ({ message }, ctx) => {
    if (ctx.mode === 'tui') {
      const key = messageKey(message);
      live.set(key, message);
      streamIds.add(key);
      refresh();
    }
  });
  pi.on('message_end', ({ message }, ctx) => {
    if (ctx.mode === 'tui') {
      const key = messageKey(message);
      const hadPartialTool =
        message.role === 'toolResult' && tools.delete(message.toolCallId);
      if (live.has(key) || hadPartialTool) {
        live.set(key, message);
      }
      refresh();
    }
  });
  pi.on(
    'tool_execution_start',
    ({ toolCallId, toolName, parentToolCallId }, ctx) => {
      if (ctx.mode === 'tui' && !parentToolCallId) {
        tools.set(toolCallId, {
          id: toolCallId,
          name: toolName,
          result: undefined,
        });
        refresh();
      }
    },
  );
  pi.on(
    'tool_execution_update',
    ({ toolCallId, toolName, partialResult, parentToolCallId }, ctx) => {
      if (ctx.mode === 'tui' && !parentToolCallId) {
        const result: unknown = partialResult;
        tools.set(toolCallId, { id: toolCallId, name: toolName, result });
        refresh();
      }
    },
  );
  pi.on('turn_start', ({ timestamp }) => {
    turnStartedAt = timestamp;
  });
  pi.on('turn_end', ({ message }) => {
    if (turnStartedAt !== undefined && message.role === 'assistant') {
      turnTimes.set(messageKey(message), Date.now() - turnStartedAt);
    }
  });
  pi.on('agent_end', () => {
    clearLive();
    refresh();
  });
  pi.on('session_tree', ({ oldLeafId, newLeafId }) => {
    branchVersion++;
    overlay?.close();
    histories.set(oldLeafId, history);
    history = histories.get(newLeafId) ?? new ReaderHistory();
    clearLive();
  });
  pi.on('session_shutdown', () => {
    branchVersion++;
    draft = undefined;
    registers = new Registers();
    overlay?.close();
    clearLive();
    streamIds.clear();
    turnTimes.clear();
    turnStartedAt = undefined;
    restoreLiveCells?.();
    restoreLiveCells = undefined;
    liveTui = undefined;
    histories.clear();
    history = new ReaderHistory();
  });

  pi.on('session_start', (_event, ctx) => {
    if (ctx.mode !== 'tui') {
      return;
    }
    restoreLiveCells?.();
    restoreLiveCells = undefined;
    if (pi.getSettings().tuiMode === 'fullscreen') {
      const actionContext = ctx;
      const localClipboard = clipboard((message) =>
        toast(actionContext, message, 'warning'),
      );
      restoreLiveCells = installLiveCells({
        resolve: (source) => {
          const blocks = createTranscript(sessionMask(pi.events).mask)(
            actionContext.sessionManager.getBranch(),
            live.values(),
            tools.values(),
            streamIds,
          );
          return blocks.find((block) =>
            'id' in source
              ? block.id === source.id
              : block.role === 'user' && block.text === source.user,
          );
        },
        duration: (id) => {
          const elapsed = turnTimes.get(id);
          return elapsed === undefined
            ? undefined
            : `· ${(elapsed / 1000).toFixed(1)}s`;
        },
        paint: (text, muted) =>
          muted
            ? actionContext.ui.theme.fg('muted', text)
            : actionContext.ui.theme.bg('selectedBg', text),
        redraw: () => liveTui?.requestRender(),
        run: (cell, key, copied) => {
          const actions = actionsFor(cell, {
            cwd: actionContext.cwd,
            copy: (text) => {
              void localClipboard
                .write({ shape: 'char', parts: [text] })
                .then((written) => {
                  if (written) {
                    copied();
                  } else {
                    toast(
                      actionContext,
                      'Could not copy to clipboard.',
                      'warning',
                    );
                  }
                });
            },
            insert: (text, mode) => {
              if (mode === 'prepare') {
                actionContext.ui.setEditorText(`! ${text}`);
                return;
              }
              actionContext.ui.setEditorText(text);
            },
            edit: (target) => {
              if ('path' in target && isSshRouted(pi.events)) {
                toast(
                  actionContext,
                  'Local file opening is disabled for SSH workspaces.',
                  'warning',
                );
                return;
              }
              if (!liveTui) {
                return;
              }
              void openNeovim(
                liveTui,
                actionContext.cwd,
                target,
                () => liveTui !== undefined,
              ).catch(() =>
                toast(
                  actionContext,
                  'Could not open Neovim. Only non-private workspace files are allowed.',
                  'warning',
                ),
              );
            },
          });
          const action = actions.find((item) => item.key === key);
          if (action) {
            action.run();
          } else if (key === '?') {
            actionContext.ui.setEditorText(
              `Why did this fail?\\n\\n${cell.text}`,
            );
          } else if (key === 'e' && cell.kind === 'file') {
            if (isSshRouted(pi.events)) {
              toast(
                actionContext,
                'Local file opening is disabled for SSH workspaces.',
                'warning',
              );
              return;
            }
            if (liveTui) {
              void openNeovim(
                liveTui,
                actionContext.cwd,
                cell.file,
                () => liveTui !== undefined,
              ).catch(() =>
                toast(
                  actionContext,
                  'Could not open Neovim. Only non-private workspace files are allowed.',
                  'warning',
                ),
              );
            }
          } else if (key === 'e') {
            const action = actions.find((item) => item.key === 'e');
            action?.run();
          }
        },
      });
    }
    pi.registerCommand('vim', {
      description: 'Open the Vim transcript reader',
      handler: async (_args, commandContext) => open(commandContext),
    });
    const previous = ctx.ui.getEditorComponent();
    const localClipboard = clipboard((message) =>
      toast(ctx, message, 'warning'),
    );
    let warned = false;
    const factory: Factory = (tui, theme, keybindings) => {
      if (tui instanceof TuiAltScreen) {
        liveTui = tui;
      }
      const editor =
        previous?.(tui, theme, keybindings) ??
        new CustomEditor(tui, theme, keybindings, { embedWorkingStatus: true });
      const prompt = attach(
        editor,
        keybindings,
        () => tui.requestRender(),
        () => {
          if (ctx.isIdle()) {
            return false;
          }
          ctx.abort();
          return true;
        },
        (text) => ctx.ui.theme.bg('selectedBg', text),
        (mode, query, hint) => promptLabel(ctx.ui.theme, mode, query, hint),
      );
      if (prompt) {
        let stashIndex = -1;
        const restoreFromStash = async (
          direction: -1 | 1,
          consume: boolean,
        ) => {
          if (prompt.snapshot().value.trim()) {
            toast(ctx, 'Clear or stash the current draft first.', 'warning');
            return;
          }
          const drafts = await listStashedDrafts();
          if (!drafts.length) {
            toast(ctx, 'No stashed drafts.', 'info');
            return;
          }
          if (consume) {
            const result = await choose(
              ctx,
              'Restore a stashed prompt',
              drafts.map((item) => `${item.id} · ${draftPreview(item, 80)}`),
            );
            const chosen =
              result.kind === 'choice'
                ? drafts[result.values[0] ?? -1]
                : undefined;
            const restored = chosen && (await consumeStashedDraft(chosen.id));
            if (restored) {
              prompt.host.setText(restored.text);
              prompt.mode = 'NORMAL';
            }
            return;
          }
          stashIndex = Math.max(
            0,
            Math.min(drafts.length - 1, stashIndex + direction),
          );
          const selected = drafts[stashIndex];
          if (selected) {
            prompt.host.setText(selected.text);
            prompt.mode = 'NORMAL';
          }
        };
        const { put } = connectPrompt(
          prompt,
          registers,
          localClipboard,
          (shortcut, count) => {
            void open(ctx, shortcut, count).catch(() =>
              toast(
                ctx,
                'Could not open the Vim transcript reader.',
                'warning',
              ),
            );
          },
          (message) => toast(ctx, message, 'warning'),
          (action) => {
            if (action.startsWith('scroll:')) {
              if (!(tui instanceof TuiAltScreen)) {
                toast(
                  ctx,
                  'Transcript scrolling requires fullscreen mode.',
                  'info',
                );
                return;
              }
              const operation = action.slice('scroll:'.length);
              if (operation === 'zt') {
                tui.scrollToTop();
              } else if (operation === 'zb') {
                tui.scrollToBottom();
              } else if (operation === 'zz') {
                tui.scrollBy(-Math.floor(tui.terminal.rows / 2));
              } else if (operation === 'ctrl+e') {
                tui.scrollBy(1);
              } else if (operation === 'ctrl+y') {
                tui.scrollBy(-1);
              } else if (operation === 'ctrl+d') {
                tui.scrollBy(Math.floor(tui.terminal.rows / 2));
              } else if (operation === 'ctrl+u') {
                tui.scrollBy(-Math.floor(tui.terminal.rows / 2));
              } else if (operation === 'ctrl+f') {
                tui.scrollBy(tui.terminal.rows);
              } else if (operation === 'ctrl+b') {
                tui.scrollBy(-tui.terminal.rows);
              }
              return;
            }
            if (action === 'yank') {
              const value = prompt.snapshot().value;
              void localClipboard.write({ shape: 'char', parts: [value] });
              return;
            }
            if (action === 'stash') {
              const value = prompt.snapshot().value;
              void stashDraft(value)
                .then((stashed) => {
                  if (!stashed) {
                    toast(ctx, 'Prompt draft is empty.', 'info');
                    return;
                  }
                  if (prompt.snapshot().value !== value) {
                    toast(
                      ctx,
                      `Stashed ${stashed.id}; the prompt changed and was kept.`,
                      'info',
                    );
                    return;
                  }
                  prompt.host.setText('');
                  prompt.mode = 'NORMAL';
                  toast(ctx, `Stashed ${stashed.id}.`, 'info');
                })
                .catch(() =>
                  toast(ctx, 'Could not stash the prompt.', 'warning'),
                );
              return;
            }
            if (action === 'history') {
              if (prompt.snapshot().value.trim()) {
                toast(
                  ctx,
                  'Clear or stash the current draft first.',
                  'warning',
                );
                return;
              }
              const blocks = createTranscript(sessionMask(pi.events).mask)(
                ctx.sessionManager.getBranch(),
                [],
                [],
                new Set(),
              ).filter((block) => block.role === 'user');
              if (!blocks.length) {
                toast(ctx, 'No prompt history in this session.', 'info');
                return;
              }
              const options = blocks.map(
                (block, index) =>
                  `${index + 1} · ${displayLabel(block.text.slice(0, 100).replaceAll(/\s+/gu, ' '))}`,
              );
              void choose(ctx, 'Select a previous prompt', options).then(
                (result) => {
                  const index =
                    result.kind === 'choice' ? (result.values[0] ?? -1) : -1;
                  const block = blocks[index];
                  if (block) {
                    prompt.host.setText(block.text);
                    prompt.mode = 'NORMAL';
                  }
                },
              );
              return;
            }
            if (action === 'transcriptSearch') {
              void open(ctx, 'g/').catch(() =>
                toast(ctx, 'Could not search the transcript.', 'warning'),
              );
              return;
            }
            if (action === 'putCode') {
              void open(ctx, 'gp').catch(() =>
                toast(ctx, 'Could not insert the last code block.', 'warning'),
              );
              return;
            }
            if (action === 'queue') {
              if (ctx.isIdle()) {
                toast(
                  ctx,
                  'Queue is available while Pi is responding.',
                  'warning',
                );
                return;
              }
              const handler = [...prompt.host.actionHandlers].find(
                ([binding]) => binding === 'app.message.followUp',
              )?.[1];
              if (handler) {
                handler();
              } else {
                toast(ctx, 'Queue action is unavailable.', 'warning');
              }
              return;
            }
            if (action === 'help') {
              toast(
                ctx,
                'Normal: h j k l w b e 0 ^ $ · d/c/y operators · v visual · / search · u undo · Ctrl+r redo · Space leader · g reader · [ ] transcript jumps',
                'info',
              );
              return;
            }
            if (action === 'stashBrowse') {
              void restoreFromStash(1, true).catch(() =>
                toast(ctx, 'Could not read stashed prompts.', 'warning'),
              );
              return;
            }
            if (action === '[s' || action === ']s') {
              void restoreFromStash(action === '[s' ? -1 : 1, false).catch(() =>
                toast(ctx, 'Could not read stashed prompts.', 'warning'),
              );
              return;
            }
            if (action === 'compact') {
              void ctx.compact();
              return;
            }
            if (action === 'usage') {
              const usage = ctx.getContextUsage();
              toast(
                ctx,
                usage
                  ? `${usage.tokens ?? 'Unknown'} / ${usage.contextWindow} tokens`
                  : 'Context usage unavailable.',
                'info',
              );
              return;
            }
            if (action === 'palette') {
              prompt.mode = 'INSERT';
              void openCommandPalette(pi, ctx).catch(() =>
                toast(ctx, 'Could not open the command palette.', 'warning'),
              );
              return;
            }
            const handler = [...prompt.host.actionHandlers].find(
              ([binding]) => binding === action,
            )?.[1];
            if (handler) {
              handler();
            } else {
              toast(ctx, `No action available for ${action}.`, 'warning');
            }
          },
        );
        draft = { prompt, put, factory: ctx.ui.getEditorComponent() };
      } else if (!warned) {
        warned = true;
        toast(ctx, 'Vim prompt is unavailable with this editor.', 'warning');
      }
      return editor;
    };
    ctx.ui.setEditorComponent(factory);
  });
}
