/**
 * Tests for deploy() in src/core/pine.js.
 * Pure unit (mocked CDP eval) — no TradingView Desktop required.
 *
 * deploy() = save → add/update on chart → poll study recalc status. It exists
 * to replace the "smart_compile, sleep 15s blindly, re-read labels to verify"
 * pipeline callers had to hand-roll.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { deploy } from '../src/core/pine.js';

const SOURCE = '//@version=6\nindicator("TQQQ熔断哨兵", overlay=false)\nplot(close)';

/** Mock evaluate keyed by substring — first matching key wins, insertion order.
 *  Values may be functions of the per-key call index. */
function mockEvaluate(responses) {
  const calls = [];
  const counts = new Map();
  const fn = async (expr) => {
    calls.push(expr);
    for (const [key, val] of Object.entries(responses)) {
      if (expr.includes(key)) {
        const n = counts.get(key) || 0;
        counts.set(key, n + 1);
        return typeof val === 'function' ? val(n) : val;
      }
    }
    return undefined;
  };
  fn.calls = calls;
  return fn;
}

function mockGetClient() {
  const keys = [];
  const client = { Input: { dispatchKeyEvent: async (ev) => { keys.push(ev); } } };
  const fn = async () => client;
  fn.keys = keys;
  return fn;
}

const FAST = { poll_interval_ms: 10, dialog_wait_ms: 0, timeout_ms: 1000 };

function study(overrides = {}) {
  return { name: 'TQQQ熔断哨兵', loading: false, failed: false, completed: true, error: null, ...overrides };
}

describe('deploy() — happy path', () => {
  it('saves + adds via Monaco actions and waits for the recalc to settle', async () => {
    const getClient = mockGetClient();
    const evaluate = mockEvaluate({
      'save.script': 'vs.editor.ICodeEditor:1:save.script',
      'add.to.chart': 'vs.editor.ICodeEditor:1:add.to.chart',
      '保存并添加到图表': null, // no header buttons in this layout
      'getModelMarkers': [],
      'isLoading': (n) => [study({ loading: n === 0, completed: n > 0 })],
      '[role="dialog"]': false,
      'getValue': SOURCE,
      'findMonacoEditor': true,
    });
    const r = await deploy({ ...FAST, _deps: { evaluate, getClient } });
    assert.equal(r.success, true);
    assert.equal(r.deploy_status, 'ok');
    assert.equal(r.save_trigger, 'vs.editor.ICodeEditor:1:save.script');
    assert.equal(r.compile_trigger, 'monaco_action:vs.editor.ICodeEditor:1:add.to.chart');
    assert.equal(r.target_study, 'TQQQ熔断哨兵');
    assert.equal(r.target_study_found, true);
    assert.equal(getClient.keys.length, 0, 'no keyboard fallback needed');
  });

  it('prefers a visible compile button over the Monaco action', async () => {
    const evaluate = mockEvaluate({
      'save.script': 'vs.editor.ICodeEditor:1:save.script',
      '保存并添加到图表': 'Update on chart',
      'add.to.chart': 'should-not-be-called',
      'getModelMarkers': [],
      'isLoading': [study()],
      '[role="dialog"]': false,
      'getValue': SOURCE,
      'findMonacoEditor': true,
    });
    const r = await deploy({ ...FAST, timeout_ms: 3000, _deps: { evaluate, getClient: mockGetClient() } });
    assert.equal(r.compile_trigger, 'Update on chart');
    assert.ok(!evaluate.calls.some(c => c.includes('add.to.chart')), 'Monaco action skipped');
  });

  it('falls back to keyboard shortcuts when neither buttons nor actions exist', async () => {
    const getClient = mockGetClient();
    const evaluate = mockEvaluate({
      'save.script': false,
      'add.to.chart': false,
      '保存并添加到图表': null,
      'getModelMarkers': [],
      'isLoading': (n) => [study({ loading: n === 0 })],
      '[role="dialog"]': false,
      'getValue': SOURCE,
      'findMonacoEditor': true,
    });
    const r = await deploy({ ...FAST, _deps: { evaluate, getClient } });
    assert.equal(r.save_trigger, 'keyboard_shortcut');
    assert.equal(r.compile_trigger, 'keyboard_shortcut');
    // Cmd/Ctrl+S down+up, Cmd/Ctrl+Enter down+up
    assert.deepEqual(getClient.keys.map(k => k.key), ['s', 's', 'Enter', 'Enter']);
    assert.equal(r.deploy_status, 'ok');
  });
});

describe('deploy() — failure modes', () => {
  it('reports compile errors from Monaco markers and stops polling', async () => {
    const evaluate = mockEvaluate({
      'save.script': 'vs.editor.ICodeEditor:1:save.script',
      'add.to.chart': 'vs.editor.ICodeEditor:1:add.to.chart',
      '保存并添加到图表': null,
      'getModelMarkers': [
        { line: 3, column: 1, message: 'Undeclared identifier "closee"', severity: 8 },
        { line: 5, column: 1, message: 'some warning', severity: 4 },
      ],
      'isLoading': [study()],
      '[role="dialog"]': false,
      'getValue': SOURCE,
      'findMonacoEditor': true,
    });
    const r = await deploy({ ...FAST, _deps: { evaluate, getClient: mockGetClient() } });
    assert.equal(r.success, false);
    assert.equal(r.deploy_status, 'compile_error');
    assert.equal(r.errors.length, 1, 'warnings (severity 4) are not fatal');
    assert.match(r.errors[0].message, /Undeclared identifier/);
  });

  it('does not fail on warnings alone', async () => {
    const evaluate = mockEvaluate({
      'save.script': 'x:save.script',
      'add.to.chart': 'x:add.to.chart',
      '保存并添加到图表': null,
      'getModelMarkers': [{ line: 1, column: 1, message: 'shadowed variable', severity: 4 }],
      'isLoading': (n) => [study({ loading: n === 0 })],
      '[role="dialog"]': false,
      'getValue': SOURCE,
      'findMonacoEditor': true,
    });
    const r = await deploy({ ...FAST, _deps: { evaluate, getClient: mockGetClient() } });
    assert.equal(r.deploy_status, 'ok');
  });

  it('reports a runtime study error', async () => {
    const evaluate = mockEvaluate({
      'save.script': 'x:save.script',
      'add.to.chart': 'x:add.to.chart',
      '保存并添加到图表': null,
      'getModelMarkers': [],
      'isLoading': [study({ failed: true, completed: false, error: 'Pine runtime error: array index out of bounds' })],
      '[role="dialog"]': false,
      'getValue': SOURCE,
      'findMonacoEditor': true,
    });
    const r = await deploy({ ...FAST, _deps: { evaluate, getClient: mockGetClient() } });
    assert.equal(r.success, false);
    assert.equal(r.deploy_status, 'study_error');
    assert.match(r.failed_studies[0].error, /array index out of bounds/);
  });

  it('times out when the study never settles', async () => {
    const evaluate = mockEvaluate({
      'save.script': 'x:save.script',
      'add.to.chart': 'x:add.to.chart',
      '保存并添加到图表': null,
      'getModelMarkers': [],
      'isLoading': [study({ loading: true, completed: false })],
      '[role="dialog"]': false,
      'getValue': SOURCE,
      'findMonacoEditor': true,
    });
    const r = await deploy({ ...FAST, _deps: { evaluate, getClient: mockGetClient() } });
    assert.equal(r.success, false);
    assert.equal(r.deploy_status, 'timeout');
    assert.match(r.note, /did not settle/);
  });

  it('ignores unrelated studies still loading elsewhere on the chart', async () => {
    const evaluate = mockEvaluate({
      'save.script': 'x:save.script',
      'add.to.chart': 'x:add.to.chart',
      '保存并添加到图表': null,
      'getModelMarkers': [],
      // our study settles immediately; an unrelated one loads forever
      'isLoading': [study(), study({ name: 'Dates calculator for continuous', loading: true })],
      '[role="dialog"]': false,
      'getValue': SOURCE,
      'findMonacoEditor': true,
    });
    const r = await deploy({ ...FAST, timeout_ms: 3000, _deps: { evaluate, getClient: mockGetClient() } });
    assert.equal(r.deploy_status, 'ok');
  });
});
