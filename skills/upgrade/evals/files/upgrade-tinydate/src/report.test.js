import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportTitle } from './report.js';

test('titles a report with its date', () => {
  assert.equal(reportTitle('2024-03-05'), 'Report for 2024-03-05');
});

test('reports an invalid date', () => {
  assert.equal(reportTitle('soon'), 'Invalid date');
});
