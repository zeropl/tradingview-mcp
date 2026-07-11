/**
 * Tests for chart-context reporting in src/core/data.js.
 * Pure unit (mocked CDP eval) — no TradingView Desktop required.
 *
 * Background: data tools said nothing about WHICH chart they read. A backtest
 * once silently shrank from 6668 to 4126 daily bars because the chart symbol
 * had been flipped from QQQ back to TQQQ between calls — nothing in the tool
 * output exposed that. Every data tool now reports chart_symbol,
 * chart_bar_count and chart_first_bar_date.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getOhlcv, getPineLines, getPineLabels, getPineTables, getPineBoxes } from '../src/core/data.js';

const CONTEXT = { symbol: 'BATS:QQQ', bar_count: 6668, first_bar_time: 922886400 }; // 1999-03-31T16:00Z

function mockEvaluate({ graphics = [], bars = null, context = CONTEXT } = {}) {
  const calls = [];
  const fn = async (expr) => {
    calls.push(expr);
    if (expr.includes('first_bar_time')) return context;          // READ_CHART_CONTEXT_JS
    if (expr.includes('_primitivesCollection')) return graphics;  // buildGraphicsJS
    if (expr.includes('lastIndex')) return bars;                  // getOhlcv bars probe
    return undefined;
  };
  fn.calls = calls;
  return fn;
}

const LINE_STUDY = [{ name: 'TQQQ熔断哨兵', count: 1, items: [{ id: 1, raw: { y1: 100, y2: 100, x1: 0, x2: 9 } }] }];
const LABEL_STUDY = [{ name: 'TQQQ熔断哨兵', count: 1, items: [{ id: 1, raw: { t: 'EXIT', y: 55.5, x: 3 } }] }];
const TABLE_STUDY = [{ name: 'TQQQ熔断哨兵', count: 1, items: [{ id: 1, raw: { tid: 0, row: 0, col: 0, t: 'hi' } }] }];
const BOX_STUDY = [{ name: 'TQQQ熔断哨兵', count: 1, items: [{ id: 1, raw: { y1: 10, y2: 20, x1: 0, x2: 1 } }] }];

describe('pine graphics tools report chart context', () => {
  it('data_get_pine_lines includes symbol, bar count and first bar date', async () => {
    const r = await getPineLines({ _deps: { evaluate: mockEvaluate({ graphics: LINE_STUDY }) } });
    assert.equal(r.chart_symbol, 'BATS:QQQ');
    assert.equal(r.chart_bar_count, 6668);
    assert.equal(r.chart_first_bar_date, '1999-03-31');
    assert.equal(r.studies[0].horizontal_levels[0], 100);
  });

  it('data_get_pine_labels includes context', async () => {
    const r = await getPineLabels({ _deps: { evaluate: mockEvaluate({ graphics: LABEL_STUDY }) } });
    assert.equal(r.chart_symbol, 'BATS:QQQ');
    assert.equal(r.chart_bar_count, 6668);
    assert.equal(r.studies[0].labels[0].text, 'EXIT');
  });

  it('data_get_pine_tables includes context', async () => {
    const r = await getPineTables({ _deps: { evaluate: mockEvaluate({ graphics: TABLE_STUDY }) } });
    assert.equal(r.chart_symbol, 'BATS:QQQ');
    assert.equal(r.chart_bar_count, 6668);
  });

  it('data_get_pine_boxes includes context', async () => {
    const r = await getPineBoxes({ _deps: { evaluate: mockEvaluate({ graphics: BOX_STUDY }) } });
    assert.equal(r.chart_symbol, 'BATS:QQQ');
    assert.deepEqual(r.studies[0].zones[0], { high: 20, low: 10 });
  });

  it('includes context even when a study filter matches nothing — the empty result itself can be the symptom of a switched chart', async () => {
    const r = await getPineLines({ study_filter: '哨兵', _deps: { evaluate: mockEvaluate({ graphics: [] }) } });
    assert.equal(r.study_count, 0);
    assert.equal(r.chart_symbol, 'BATS:QQQ');
    assert.equal(r.chart_bar_count, 6668);
  });

  it('degrades gracefully when the context probe fails', async () => {
    const evaluate = async (expr) => {
      if (expr.includes('first_bar_time')) throw new Error('CDP hiccup');
      if (expr.includes('_primitivesCollection')) return LINE_STUDY;
      return undefined;
    };
    const r = await getPineLines({ _deps: { evaluate } });
    assert.equal(r.success, true, 'data still returned');
    assert.equal(r.chart_symbol, undefined);
  });
});

describe('data_get_ohlcv reports chart context', () => {
  const BARS = {
    bars: [
      { time: 1700000000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
      { time: 1700086400, open: 1.5, high: 3, low: 1, close: 2.5, volume: 20 },
    ],
    total_bars: 6668,
    source: 'direct_bars',
  };

  it('full mode includes chart context alongside bars', async () => {
    const r = await getOhlcv({ _deps: { evaluate: mockEvaluate({ bars: BARS }) } });
    assert.equal(r.chart_symbol, 'BATS:QQQ');
    assert.equal(r.chart_bar_count, 6668);
    assert.equal(r.chart_first_bar_date, '1999-03-31');
    assert.equal(r.bar_count, 2);
  });

  it('summary mode includes chart context too', async () => {
    const r = await getOhlcv({ summary: true, _deps: { evaluate: mockEvaluate({ bars: BARS }) } });
    assert.equal(r.chart_symbol, 'BATS:QQQ');
    assert.equal(r.chart_bar_count, 6668);
    assert.equal(r.close, 2.5);
  });
});
