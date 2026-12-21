import { rm } from 'node:fs/promises';
import { basename } from 'node:path';

import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from '@earendil-works/pi-coding-agent';
import type { SelectItem } from '@earendil-works/pi-tui';
import { resolveSource, searchSkills } from 'skills';
import type { SkillInfo, SkillSource } from 'skills';

import { completeArgs } from '../lib/completions.ts';
import {
  installedState,
  listProjectSkills,
  parseSkillCommand,
  parseSource,
  placeSkill,
  readManifest,
  removeSkill,
  skillSubcommands,
  stageSkills,
} from '../lib/skills-sh.ts';
import { confirmOverlay } from '../lib/ui/confirm-dialog.ts';
import { displayLabel, inspectPick, inspectText } from '../lib/ui/index.ts';
import { inputDialog } from '../lib/ui/input-dialog.ts';
import { toast } from '../lib/ui/toast.ts';

const compact = new Intl.NumberFormat('en', { notation: 'compact' });

function errorMessage(error: unknown): string {
  return displayLabel(error instanceof Error ? error.message : String(error));
}

// Callers make this their last statement: ctx.reload() ends the handler's frame.
async function offerReload(ctx: ExtensionCommandContext): Promise<void> {
  if (
    await confirmOverlay(
      ctx,
      'Reload pi?',
      'Load the changed project skills now.',
    )
  ) {
    await ctx.reload();
  }
}

async function chooseSkills(
  ctx: ExtensionCommandContext,
  repo: string,
  skills: ReadonlyArray<SkillInfo>,
  wanted?: string,
): Promise<Array<SkillInfo>> {
  if (wanted) {
    // skills.sh slugs can differ from display names, so compare both forms.
    const slug = (name: string) =>
      name.toLowerCase().replaceAll(/[^a-z0-9._]+/gu, '-');
    const match = skills.find(
      (skill) => skill.name === wanted || slug(skill.name) === slug(wanted),
    );
    if (!match) {
      throw new Error(`No skill named ${wanted} in ${repo}.`);
    }
    return [match];
  }
  if (skills.length <= 1) {
    return [...skills];
  }
  const picked = await inspectPick(ctx, `Skills in ${repo}`, [
    {
      value: '*',
      label: 'All skills',
      description: `${skills.length} skills`,
    },
    ...skills.map((skill) => ({
      value: skill.name,
      label: skill.name,
      description: skill.description,
    })),
  ]);
  if (picked === undefined) {
    return [];
  }
  if (picked === '*') {
    return [...skills];
  }
  return skills.filter((skill) => skill.name === picked);
}

async function installFrom(
  ctx: ExtensionCommandContext,
  repo: string,
  source: SkillSource,
  names: ReadonlyArray<string>,
  replaceTracked: boolean,
): Promise<Array<string>> {
  const stage = await stageSkills(source, names);
  const placed: Array<string> = [];
  try {
    for (const skill of stage.skills) {
      const name = basename(skill.dir);
      const state = await installedState(ctx.cwd, name);
      if (state === 'untracked') {
        toast(
          ctx,
          `.pi/skills/${name} exists and was not installed by /skill; skipped.`,
          'warning',
        );
        continue;
      }
      if (
        state === 'tracked' &&
        !replaceTracked &&
        !(await confirmOverlay(
          ctx,
          `Replace ${name}?`,
          `Overwrite the installed copy in .pi/skills/${name}.`,
        ))
      ) {
        continue;
      }
      placed.push(await placeSkill(ctx.cwd, repo, skill, true));
    }
  } finally {
    await rm(stage.root, { recursive: true, force: true });
  }
  return placed;
}

async function add(ctx: ExtensionCommandContext, input: string): Promise<void> {
  const text =
    input.trim() ||
    (
      await inputDialog(ctx, 'Install from owner/repo or owner/repo@skill')
    )?.trim();
  if (!text) {
    return;
  }

  const { repo, skill } = parseSource(text);
  toast(ctx, `Fetching ${repo}…`, 'info');
  const source = await resolveSource(repo, { cwd: ctx.cwd });
  let placed: Array<string> = [];
  try {
    const chosen = await chooseSkills(ctx, repo, source.skills, skill);
    if (chosen.length === 0) {
      return;
    }
    const approved = await confirmOverlay(
      ctx,
      `Install ${chosen.length === 1 ? chosen[0]?.name : `${chosen.length} skills`} into .pi/skills?`,
      `From ${repo}. Project skills can tell the model to run scripts; review them before use.`,
      {
        content: chosen
          .map((item) => `${item.name} — ${item.description}`)
          .join('\n'),
      },
    );
    if (!approved) {
      return;
    }
    placed = await installFrom(
      ctx,
      repo,
      source,
      chosen.map((item) => item.name),
      false,
    );
  } finally {
    await source.dispose();
  }
  if (placed.length > 0) {
    toast(ctx, `Installed ${placed.join(', ')} into .pi/skills.`, 'info');
    await offerReload(ctx);
  }
}

async function find(
  ctx: ExtensionCommandContext,
  query: string,
): Promise<void> {
  const text =
    query.trim() || (await inputDialog(ctx, 'Search skills.sh'))?.trim();
  if (!text) {
    return;
  }

  toast(ctx, `Searching skills.sh for "${text}"…`, 'info');
  const { skills } = await searchSkills(text, { limit: 20 });
  if (skills.length === 0) {
    toast(ctx, `No skills found for "${text}".`, 'info');
    return;
  }
  const items: Array<SelectItem> = skills.map((hit) => ({
    value: hit.source,
    label: hit.name,
    description: `${hit.source} · ${
      hit.installs === undefined
        ? 'installs unknown'
        : `${compact.format(hit.installs)} installs`
    }`,
  }));
  const picked = await inspectPick(ctx, `skills.sh · ${text}`, items);
  if (picked !== undefined) {
    await add(ctx, picked);
  }
}

async function list(ctx: ExtensionCommandContext): Promise<void> {
  const skills = await listProjectSkills(ctx.cwd);
  if (skills.length === 0) {
    toast(ctx, 'No project skills in .pi/skills.', 'info');
    return;
  }
  const lines = skills.map(({ name, record, missing }) => {
    if (!record) {
      return `${name} · local`;
    }
    const origin = `${name} · ${record.repo}@${record.skill} · ${record.installedAt.slice(0, 10)}`;
    return missing ? `${origin} · missing` : origin;
  });
  await inspectText(ctx, `Project skills · ${skills.length}`, lines.join('\n'));
}

async function remove(
  ctx: ExtensionCommandContext,
  arg: string,
): Promise<void> {
  const manifest = await readManifest(ctx.cwd);
  const tracked = Object.keys(manifest);
  if (!arg.trim() && tracked.length === 0) {
    toast(ctx, 'No skills installed by /skill.', 'info');
    return;
  }
  const name =
    arg.trim() ||
    (await inspectPick(
      ctx,
      'Remove a skill',
      tracked.map((key) => ({
        value: key,
        label: key,
        description: `${manifest[key]?.repo}@${manifest[key]?.skill}`,
      })),
    ));
  if (!name) {
    return;
  }
  if (
    !(await confirmOverlay(
      ctx,
      `Remove ${name}?`,
      `Deletes .pi/skills/${name}.`,
    ))
  ) {
    return;
  }
  await removeSkill(ctx.cwd, name);
  toast(ctx, `Removed ${name}.`, 'info');
  await offerReload(ctx);
}

async function update(ctx: ExtensionCommandContext): Promise<void> {
  const entries = Object.entries(await readManifest(ctx.cwd));
  if (entries.length === 0) {
    toast(ctx, 'No skills installed by /skill.', 'info');
    return;
  }
  const approved = await confirmOverlay(
    ctx,
    `Update ${entries.length} skills?`,
    'Replaces the copies in .pi/skills with the latest upstream versions. Local edits are lost.',
    {
      content: entries
        .map(([name, record]) => `${name} — ${record.repo}@${record.skill}`)
        .join('\n'),
    },
  );
  if (!approved) {
    return;
  }

  const updated: Array<string> = [];
  const failed: Array<string> = [];
  for (const [repo, group] of Map.groupBy(
    entries,
    ([, record]) => record.repo,
  )) {
    try {
      const source = await resolveSource(repo, { cwd: ctx.cwd });
      try {
        updated.push(
          ...(await installFrom(
            ctx,
            repo,
            source,
            group.map(([, record]) => record.skill),
            true,
          )),
        );
      } finally {
        await source.dispose();
      }
    } catch (error) {
      failed.push(`${repo}: ${errorMessage(error)}`);
    }
  }
  toast(
    ctx,
    [`Updated ${updated.length} of ${entries.length} skills.`, ...failed].join(
      '\n',
    ),
    failed.length > 0 ? 'warning' : 'info',
  );
  if (updated.length > 0) {
    await offerReload(ctx);
  }
}

export default function skillCommand(pi: ExtensionAPI): void {
  pi.registerCommand('skill', {
    description: 'Find and install skills.sh skills into .pi/skills',
    getArgumentCompletions: completeArgs(skillSubcommands),
    async handler(args, ctx) {
      if (ctx.mode !== 'tui') {
        toast(ctx, '/skill needs the interactive TUI.', 'warning');
        return;
      }
      const { kind, arg } = parseSkillCommand(args);
      try {
        switch (kind) {
          case 'find':
            await find(ctx, arg);
            return;
          case 'add':
            await add(ctx, arg);
            return;
          case 'list':
            await list(ctx);
            return;
          case 'remove':
            await remove(ctx, arg);
            return;
          case 'update':
            await update(ctx);
            return;
        }
      } catch (error) {
        toast(ctx, errorMessage(error), 'error');
      }
    },
  });
}
