/**
 * Tests for newScript() overwrite protection in src/core/pine.js.
 * Pure unit (mocked CDP eval) — no TradingView Desktop required.
 *
 * Background: newScript() used to blindly setValue() a template into the
 * current editor. When the editor was bound to a saved cloud script, the next
 * save/compile overwrote that script in place (a user's saved script was
 * destroyed this way and had to be restored from pine-facade version history).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { newScript } from '../src/core/pine.js';

/**
 * Mock evaluate keyed by substring — first matching key wins, insertion order.
 * Values may be functions (called with the per-key call index).
 */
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

const UNBOUND = { bound: false, script_name: null, storage_key: null, dock: 'bottom' };
const BOUND = { bound: true, script_id: 'USER;abc123', script_name: 'TQQQ熔断哨兵', storage_key: 'bottom_last_edited_script', dock: 'bottom' };

describe('newScript() — unbound editor (untitled buffer)', () => {
  it('sets the template via setValue as before', async () => {
    const evaluate = mockEvaluate({
      'localStorage.getItem': UNBOUND,
      'setValue': true,
      'findMonacoEditor': true, // ensurePineEditorOpen probe
    });
    const r = await newScript({ type: 'indicator', _deps: { evaluate } });
    assert.equal(r.success, true);
    assert.equal(r.action, 'new_script_created');
    assert.ok(evaluate.calls.some(c => c.includes('setValue')), 'template was injected');
  });
});

describe('newScript() — editor bound to a saved script', () => {
  it('refuses to setValue and throws when the menu flow is unavailable', async () => {
    const evaluate = mockEvaluate({
      'localStorage.getItem': BOUND,
      '打开脚本|Open script': false, // header hidden in this layout
      'getValue': '//@version=6\nindicator("TQQQ熔断哨兵")',
      'setValue': true,
      'findMonacoEditor': true,
    });
    await assert.rejects(
      () => newScript({ type: 'indicator', _deps: { evaluate } }),
      /TQQQ熔断哨兵.*overwrite/s
    );
    assert.ok(!evaluate.calls.some(c => c.includes('setValue')), 'no template was injected over the saved script');
  });

  it('throws when the menu opens but "Create new" never appears', async () => {
    const evaluate = mockEvaluate({
      'localStorage.getItem': BOUND,
      '打开脚本|Open script': true,
      '创建新的|新建|Create new': null, // menu item never appears
      'getValue': 'old source',
      'findMonacoEditor': true,
    });
    await assert.rejects(
      () => newScript({ type: 'indicator', _deps: { evaluate } }),
      /Create new \/ 创建新的/
    );
    assert.ok(!evaluate.calls.some(c => c.includes('setValue')), 'no silent setValue fallback');
  });

  it('succeeds when the menu flow rebinds the editor (binding cleared)', async () => {
    const evaluate = mockEvaluate({
      // bound on the first read (guard), unbound once the menu flow completes
      'localStorage.getItem': (n) => (n === 0 ? BOUND : UNBOUND),
      '打开脚本|Open script': true,
      '创建新的|新建|Create new': '创建新的',
      '指标|Indicator': '指标',
      'getValue': '//@version=6\nindicator("TQQQ熔断哨兵")',
      'findMonacoEditor': true,
    });
    const r = await newScript({ type: 'indicator', _deps: { evaluate } });
    assert.equal(r.success, true);
    assert.equal(r.action, 'new_script_created_via_menu');
    assert.equal(r.previous_script, 'TQQQ熔断哨兵');
  });

  it('succeeds when the buffer content changes even if binding read is stale', async () => {
    const evaluate = mockEvaluate({
      'localStorage.getItem': BOUND, // localStorage not yet refreshed by the page
      '打开脚本|Open script': true,
      '创建新的|新建|Create new': '创建新的',
      '策略|Strategy': '策略',
      'getValue': (n) => (n === 0 ? 'old source' : '//@version=6\nstrategy("My strategy")'),
      'findMonacoEditor': true,
    });
    const r = await newScript({ type: 'strategy', _deps: { evaluate } });
    assert.equal(r.success, true);
    assert.equal(r.action, 'new_script_created_via_menu');
  });
});
