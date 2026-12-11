import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { JsonObject } from '@devastion/harness';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { generateHtml } from '../skill-creator/scripts/generate-report.ts';
import type {
  HistoryItem,
  QueryResult,
} from '../skill-creator/scripts/generate-report.ts';
import { improvementPrompt } from '../skill-creator/scripts/improve-description.ts';
import {
  commandContent,
  triggerDetector,
} from '../skill-creator/scripts/run-eval.ts';
import { splitEvalSet } from '../skill-creator/scripts/run-loop.ts';
import { parseSkillMd } from '../skill-creator/scripts/utils.ts';

const dirs: Array<string> = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function skill(frontmatter: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'skill-test-'));
  dirs.push(dir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\n${frontmatter}\n---\n\n# Body\n`);
  return dir;
}

const result = (
  query: string,
  shouldTrigger: boolean,
  triggers: number,
): QueryResult => ({
  query,
  should_trigger: shouldTrigger,
  trigger_rate: triggers / 3,
  triggers,
  runs: 3,
  pass: shouldTrigger ? triggers >= 2 : triggers < 2,
});

const update = (event: Record<string, string | JsonObject>): string =>
  `${JSON.stringify({ type: 'message_update', assistantMessageEvent: event })}\n`;

const item = (iteration: number, testPassed: number): HistoryItem => {
  const train = [result('<train>', true, 3)];
  const test = [result('test q', false, testPassed === 1 ? 0 : 3)];
  return {
    iteration,
    description: `desc ${iteration}`,
    train_passed: 1,
    train_failed: 0,
    train_total: 1,
    train_results: train,
    test_passed: testPassed,
    test_failed: 1 - testPassed,
    test_total: 1,
    test_results: test,
    passed: 1,
    failed: 0,
    total: 1,
    results: train,
  };
};

describe('parseSkillMd', () => {
  it('reads a quoted name and a plain description', () => {
    expect(
      parseSkillMd(skill('name: "pdf"\ndescription: \'Fill forms.\'')),
    ).toMatchObject({
      name: 'pdf',
      description: 'Fill forms.',
    });
  });

  it('joins a block scalar description', () => {
    expect(
      parseSkillMd(
        skill(
          'name: pdf\ndescription: >\n  Fill forms.\n  Use it often.\nlicense: x',
        ),
      ).description,
    ).toBe('Fill forms. Use it often.');
  });

  it('rejects a file without frontmatter', () => {
    const dir = skill('name: x');
    writeFileSync(join(dir, 'SKILL.md'), '# no frontmatter\n');
    expect(() => parseSkillMd(dir)).toThrow('no opening ---');
  });
});

describe('commandContent', () => {
  it('writes a skill whose description is a block scalar', () => {
    expect(
      commandContent('pdf', 'pdf-skill-1234abcd', 'Line one\nline two'),
    ).toBe(
      '---\nname: pdf-skill-1234abcd\ndescription: |\n  Line one\n  line two\n---\n\n# pdf\n\nThis skill handles: Line one\nline two\n',
    );
  });
});

describe('triggerDetector', () => {
  it('triggers as soon as a read names the skill', () => {
    const detector = triggerDetector('pdf-skill-1');
    expect(
      detector.feed(update({ type: 'toolcall_start', toolName: 'read' })),
    ).toBe(false);
    const stdout = [
      update({ type: 'toolcall_start', toolName: 'read' }),
      update({ type: 'toolcall_delta', delta: '{"path":"/h/pdf-skill-1/SKI' }),
    ].join('');
    expect(triggerDetector('pdf-skill-1').feed(stdout)).toBe(true);
  });

  it('stops without a trigger at the first other tool', () => {
    const detector = triggerDetector('pdf-skill-1');
    expect(
      detector.feed(update({ type: 'toolcall_start', toolName: 'bash' })),
    ).toBe(true);
    expect(detector.result()).toBe(false);
  });

  it('counts a read of another file as no trigger', () => {
    const detector = triggerDetector('pdf-skill-1');
    const stdout = [
      update({ type: 'toolcall_start', toolName: 'read' }),
      update({ type: 'toolcall_delta', delta: '{"path":"src/a.ts"}' }),
      update({
        type: 'toolcall_end',
        toolCall: { arguments: { path: 'src/a.ts' } },
      }),
    ].join('');
    expect(detector.feed(stdout)).toBe(true);
    expect(detector.result()).toBe(false);
  });

  it('counts an answer without tools as no trigger', () => {
    const detector = triggerDetector('pdf-skill-1');
    const end = `${JSON.stringify({
      type: 'message_end',
      message: { role: 'assistant', content: [{ type: 'text', text: 'Hi' }] },
    })}\n`;
    expect(detector.feed(end)).toBe(true);
    expect(detector.result()).toBe(false);
  });

  it('waits for a complete line', () => {
    const detector = triggerDetector('pdf-skill-1');
    const line = update({ type: 'toolcall_start', toolName: 'bash' });
    expect(detector.feed(line.slice(0, 10))).toBe(false);
    expect(detector.feed(line)).toBe(true);
  });
});

describe('splitEvalSet', () => {
  it('maps train to train and validation to test', () => {
    const [train, test] = splitEvalSet([
      { query: 'a', should_trigger: true, split: 'train' },
      { query: 'b', should_trigger: false, split: 'validation' },
    ]);
    expect(train.map((q) => q.query)).toEqual(['a']);
    expect(test.map((q) => q.query)).toEqual(['b']);
  });

  it('rejects a query without a split', () => {
    expect(() => splitEvalSet([{ query: 'a', should_trigger: true }])).toThrow(
      'every query needs "split"',
    );
  });
});

describe('improvementPrompt', () => {
  it('lists failures and earlier attempts', () => {
    const prompt = improvementPrompt({
      skillName: 'pdf',
      skillContent: 'BODY',
      currentDescription: 'Fill forms.',
      evalResults: {
        results: [result('missed', true, 0), result('false hit', false, 3)],
        summary: { passed: 0, failed: 2, total: 2 },
      },
      history: [{ description: 'Old.', train_passed: 1, train_total: 2 }],
    });
    expect(prompt).toContain('"Fill forms."');
    expect(prompt).toContain('Current scores (Train: 0/2)');
    expect(prompt).toContain(
      'FAILED TO TRIGGER (should have triggered but didn\'t):\n  - "missed" (triggered 0/3 times)',
    );
    expect(prompt).toContain(
      'FALSE TRIGGERS (triggered but shouldn\'t have):\n  - "false hit" (triggered 3/3 times)',
    );
    expect(prompt).toContain('<attempt train=1/2>\nDescription: "Old."');
    expect(prompt).toContain('<skill_content>\nBODY\n</skill_content>');
  });
});

describe('generateHtml (report)', () => {
  it('escapes queries and marks the best test iteration', () => {
    const html = generateHtml(
      {
        original_description: 'a & b',
        best_description: 'desc 2',
        best_score: '1/1',
        best_test_score: '1/1',
        iterations_run: 2,
        train_size: 1,
        test_size: 1,
        history: [item(1, 0), item(2, 1)],
      },
      true,
      'pdf',
    );
    expect(html).toContain('<meta http-equiv="refresh" content="5">');
    expect(html).toContain(
      '<title>pdf — Skill Description Optimization</title>',
    );
    expect(html).toContain('a &amp; b');
    expect(html).toContain('<th class="positive-col">&lt;train&gt;</th>');
    expect(html).toContain('<th class="test-col negative-col">test q</th>');
    expect(html).toMatch(/<tr class="best-row">\s*<td>2<\/td>/);
    expect(html).toContain('(test)');
  });
});
