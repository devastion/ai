import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import answer from '@devastion/answer';
import banner from '@devastion/banner';
import btw from '@devastion/btw';
import checkpoint from '@devastion/checkpoint';
import goal from '@devastion/goal';
import hammerspoon from '@devastion/hammerspoon';
import notify from '@devastion/notify';
import planMode from '@devastion/plan-mode';
import question from '@devastion/question';
import redact from '@devastion/redact';
import resources from '@devastion/resources';
import review from '@devastion/review';
import safetyGate from '@devastion/safety-gate';
import sessionName from '@devastion/session-name';
import ssh from '@devastion/ssh';
import statusline from '@devastion/statusline';
import subagents from '@devastion/subagents';
import systemPrompt from '@devastion/system-prompt';
import telemetry from '@devastion/telemetry';
import tmux from '@devastion/tmux';
import todo from '@devastion/todo';
import tools from '@devastion/tools';
import vim from '@devastion/vim';
import piFff from '@ff-labs/pi-fff/src/index.ts';
import contextMode from './node_modules/context-mode/pi/index.js';
import piWebAccess from 'pi-web-access/dist/index.js';

const plugins: Array<InlineExtension> = [
  { name: 'answer', factory: answer },
  { name: 'banner', factory: banner },
  { name: 'btw', factory: btw },
  { name: 'checkpoint', factory: checkpoint },
  { name: 'goal', factory: goal },
  { name: 'hammerspoon', factory: hammerspoon },
  { name: 'notify', factory: notify },
  { name: 'plan-mode', factory: planMode },
  { name: 'question', factory: question },
  { name: 'redact', factory: redact },
  { name: 'resources', factory: resources },
  { name: 'review', factory: review },
  { name: 'safety-gate', factory: safetyGate },
  { name: 'session-name', factory: sessionName },
  { name: 'ssh', factory: ssh },
  { name: 'statusline', factory: statusline },
  { name: 'subagents', factory: subagents },
  { name: 'system-prompt', factory: systemPrompt },
  { name: 'telemetry', factory: telemetry },
  { name: 'tmux', factory: tmux },
  { name: 'todo', factory: todo },
  { name: 'tools', factory: tools },
  { name: 'vim', factory: vim },
  { name: 'pi-fff', factory: piFff },
  { name: 'context-mode', factory: contextMode },
  { name: 'pi-web-access', factory: piWebAccess },
];

export default plugins;
