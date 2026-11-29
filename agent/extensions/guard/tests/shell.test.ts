import { describe, expect, it } from 'vitest';

import { UNPARSABLE, segments } from '../src/shell.ts';

describe('segments', () => {
  it('returns a simple command once', () => {
    expect(segments('ls -la')).toStrictEqual(['ls -la']);
  });

  it('puts the full command first and splits on operators', () => {
    expect(segments('a && b || c; d | e & f\ng')).toStrictEqual([
      'a && b || c; d | e & f\ng',
      'a',
      'b',
      'c',
      'd',
      'e',
      'f',
      'g',
    ]);
  });

  it('does not split inside quotes', () => {
    expect(segments(`echo "a; b" 'c | d'`)).toStrictEqual([`echo "a; b" 'c | d'`]);
  });

  it('does not split redirections like 2>&1 or &>', () => {
    expect(segments('make 2>&1 | tee log')).toStrictEqual(['make 2>&1 | tee log', 'make 2>&1', 'tee log']);
    expect(segments('make &> out')).toStrictEqual(['make &> out']);
  });

  it('descends into $( ) and backticks', () => {
    expect(segments('echo $(rm -r -f x)')).toContain('rm -r -f x');
    expect(segments('echo `git push --force`')).toContain('git push --force');
    expect(segments('echo "$(a $(b))"')).toStrictEqual(expect.arrayContaining(['a $(b)', 'b']));
  });

  it.each([
    ['bash -c "git push --force"', 'git push --force'],
    ["sh -c 'rm -rf x; ls'", 'rm -rf x'],
    ['sudo zsh -lc "rm -rf x"', 'rm -rf x'],
    ['eval rm -rf x', 'rm -rf x'],
    ['pwsh -Command "Remove-Item -Recurse -Force x"', 'Remove-Item -Recurse -Force x'],
    ["powershell -NoProfile -c 'ls'", 'ls'],
  ])('extracts the payload of %s', (command, payload) => {
    expect(segments(command)).toContain(payload);
  });

  it.each(['echo "oops', "echo 'oops", 'echo $(oops', 'echo `oops'])('marks %s as unparsable', (command) => {
    expect(segments(command)).toContain(UNPARSABLE);
  });

  it('marks recursion deeper than 3 as unparsable', () => {
    expect(segments(`bash -c "bash -c 'bash -c \\"echo hi\\"'"`)).not.toContain(UNPARSABLE);
    expect(segments('echo $(echo $(echo $(echo $(echo $(echo hi)))))')).toContain(UNPARSABLE);
  });

  it('returns an empty first segment for an empty command', () => {
    expect(segments('')).toStrictEqual(['']);
  });
});
