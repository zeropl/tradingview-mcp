/**
 * Tests for setSource() automatic backup in src/core/pine.js.
 * Pure unit (mocked CDP eval) — no TradingView Desktop required.
 *
 * setSource() overwrites the editor buffer unconditionally; the backup in the
 * return value is the only recovery path when the buffer held unsaved work.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setSource } from '../src/core/pine.js';

function mockEvaluate(prevSource) {
  const calls = [];
  const fn = async (expr) => {
    calls.push(expr);
    if (expr.includes('getValue') && expr.includes('setValue')) return { prev: prevSource };
    if (expr.includes('findMonacoEditor')) return true; // ensurePineEditorOpen probe
    return undefined;
  };
  fn.calls = calls;
  return fn;
}

describe('setSource() — backup of the overwritten buffer', () => {
  it('returns the old source inline when small', async () => {
    const evaluate = mockEvaluate('//@version=6\nindicator("old")');
    const r = await setSource({ source: '//@version=6\nindicator("new")', _deps: { evaluate } });
    assert.equal(r.success, true);
    assert.equal(r.previous_source, '//@version=6\nindicator("old")');
    assert.equal(r.previous_source_path, undefined);
  });

  it('reads and replaces the buffer in a single page-side evaluate', async () => {
    const evaluate = mockEvaluate('old');
    await setSource({ source: 'new', _deps: { evaluate } });
    const rw = evaluate.calls.filter(c => c.includes('setValue'));
    assert.equal(rw.length, 1, 'exactly one read+write evaluate');
    assert.ok(rw[0].includes('getValue'), 'the write call also reads the previous value');
  });

  it('writes large sources to a temp file and returns the path', async () => {
    const big = '// line\n'.repeat(3000); // 24k chars > 8k inline limit
    const evaluate = mockEvaluate(big);
    const r = await setSource({ source: 'new', _deps: { evaluate } });
    assert.equal(r.previous_source, undefined, 'not inlined');
    assert.equal(r.previous_source_chars, big.length);
    assert.ok(r.previous_source_path, 'backup file path returned');
    assert.equal(readFileSync(r.previous_source_path, 'utf8'), big, 'backup file holds the exact old source');
  });

  it('flags a no-op overwrite instead of echoing the source back', async () => {
    const same = '//@version=6\nindicator("same")';
    const evaluate = mockEvaluate(same);
    const r = await setSource({ source: same, _deps: { evaluate } });
    assert.equal(r.previous_source_unchanged, true);
    assert.equal(r.previous_source, undefined);
  });

  it('still throws when Monaco is missing', async () => {
    const evaluate = async (expr) => (expr.includes('findMonacoEditor') && !expr.includes('setValue') ? true : null);
    await assert.rejects(() => setSource({ source: 'x', _deps: { evaluate } }), /setValue/);
  });
});
