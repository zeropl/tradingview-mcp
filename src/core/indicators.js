/**
 * Core indicator settings logic.
 */
import { evaluate, safeString } from '../connection.js';

const CHART_API = 'window.TradingViewApi._activeChartWidgetWV.value()';
const DIALOG = '[data-name="indicators-dialog"]';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// Read result rows out of the open Indicators dialog. The results pane is a
// VIRTUALIZED list of absolutely-positioned rows: section headers contain an
// <h3> (title-case: "My scripts", "Technicals", …), result rows don't. Rows
// are read by that stable structure, NOT the hashed class names
// (container-HtNLE8A5, …) which change on every TradingView build. Titles are
// read from the row's whole textContent (search highlighting fragments the
// text into multiple <span>s, so leaf-node matching would break).
const READ_RESULTS_JS = `
  (function() {
    var dlg = document.querySelector('${DIALOG}');
    if (!dlg) return { open: false };
    var scroll = dlg.querySelector('[class*="scroll"]') || dlg;
    var rows = scroll.querySelectorAll('[class*="container"]');
    var results = [], section = null;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var h3 = r.querySelector('h3');
      if (h3 && r.contains(h3) && h3.parentElement === r) { section = (h3.textContent || '').trim(); continue; }
      var titleEl = r.querySelector('[class*="title"]');
      if (!titleEl) continue;
      var title = (titleEl.textContent || '').trim();
      if (!title) continue;
      results.push({ title: title, section: section });
    }
    return { open: true, results: results };
  })()
`;

async function openDialog() {
  const opened = await evaluate(`
    (function() {
      if (document.querySelector('${DIALOG}')) return 'already';
      var btn = document.querySelector('[data-name="open-indicators-dialog"]');
      if (!btn) return 'no-button';
      btn.click();
      return 'clicked';
    })()
  `);
  if (opened === 'no-button') throw new Error('Indicators toolbar button not found.');
  for (let i = 0; i < 20; i++) {
    await delay(200);
    const ready = await evaluate(`!!document.querySelector('${DIALOG} input')`);
    if (ready) return;
  }
  throw new Error('Indicators dialog did not open.');
}

async function typeQuery(query) {
  await evaluate(`
    (function() {
      var inp = document.querySelector('${DIALOG} input');
      if (!inp) return false;
      inp.focus();
      var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(inp, ${safeString(query)});
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()
  `);
  await delay(1200);
}

async function closeDialog() {
  await evaluate(`
    (function() {
      var dlg = document.querySelector('${DIALOG}');
      if (!dlg) return;
      var close = dlg.querySelector('[data-name="close"], [class*="close"] button, button[class*="close"]');
      if (close) { close.click(); return; }
    })()
  `);
  await delay(300);
}

/**
 * Search TradingView's Indicators dialog — covers built-ins, strategies,
 * community/public scripts, and your saved scripts (everything the manual
 * search box returns).
 */
export async function searchStudies({ query, limit } = {}) {
  if (!query || !String(query).trim()) throw new Error('query is required.');
  const cap = limit || 25;
  await openDialog();
  await typeQuery(query);
  const res = await evaluate(READ_RESULTS_JS);
  await closeDialog();
  if (!res || !res.open) throw new Error('Indicators dialog closed unexpectedly during search.');
  const results = (res.results || []).map(({ title, section }) => ({ title, section })).slice(0, cap);
  return { success: true, query, count: results.length, results };
}

/**
 * Search then add a study by clicking its result row. `match` (default =
 * query) is matched case-insensitively against result titles; the first
 * matching row is added. Verifies a new study landed on the chart.
 */
export async function addStudyFromSearch({ query, match, section } = {}) {
  if (!query || !String(query).trim()) throw new Error('query is required.');
  const want = String(match || query).trim();

  const before = await evaluate(`${CHART_API}.getAllStudies().map(function(s){return s.id;})`);

  await openDialog();
  await typeQuery(query);

  const clicked = await evaluate(`
    (function() {
      var dlg = document.querySelector('${DIALOG}');
      if (!dlg) return { error: 'dialog closed' };
      var scroll = dlg.querySelector('[class*="scroll"]') || dlg;
      var want = ${safeString(want.toLowerCase())};
      var wantSection = ${section ? safeString(String(section).toLowerCase()) : 'null'};
      var rows = scroll.querySelectorAll('[class*="container"]');
      var section = null, exact = null, contains = null;
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var h3 = r.querySelector('h3');
        if (h3 && h3.parentElement === r) { section = (h3.textContent || '').trim().toLowerCase(); continue; }
        if (wantSection && section !== wantSection) continue;
        var titleEl = r.querySelector('[class*="title"]');
        if (!titleEl) continue;
        var t = (titleEl.textContent || '').trim();
        var tl = t.toLowerCase();
        if (tl === want && !exact) exact = { row: r, title: t, section: section };
        if (tl.indexOf(want) !== -1 && !contains) contains = { row: r, title: t, section: section };
      }
      var pick = exact || contains;
      if (!pick) return { error: 'No result matching "' + want + '" found.' };
      pick.row.click();
      return { clicked: pick.title, section: pick.section };
    })()
  `);

  if (clicked && clicked.error) { await closeDialog(); throw new Error(clicked.error); }

  await delay(1500);
  await closeDialog();

  const after = await evaluate(`${CHART_API}.getAllStudies().map(function(s){return { id: s.id, name: s.getStudyMeta ? s.getStudyMeta().description : (s.name || null) };})`);
  const beforeSet = new Set(before || []);
  const added = (after || []).filter((s) => !beforeSet.has(s.id));

  return {
    success: added.length > 0,
    added_from_search: clicked?.clicked || null,
    section: clicked?.section || null,
    entity_id: added[0]?.id || null,
    added_count: added.length,
  };
}

export async function setInputs({ entity_id, inputs: inputsRaw }) {
  const inputs = inputsRaw ? (typeof inputsRaw === 'string' ? JSON.parse(inputsRaw) : inputsRaw) : undefined;
  if (!entity_id) throw new Error('entity_id is required. Use chart_get_state to find study IDs.');
  if (!inputs || typeof inputs !== 'object' || Object.keys(inputs).length === 0) {
    throw new Error('inputs must be a non-empty object, e.g. { length: 50 }');
  }

  const inputsJson = JSON.stringify(inputs);

  const result = await evaluate(`
    (function() {
      var chart = ${CHART_API};
      var study = chart.getStudyById(${safeString(entity_id)});
      if (!study) return { error: 'Study not found: ' + ${safeString(entity_id)} };
      var currentInputs = study.getInputValues();
      var overrides = ${inputsJson};

      // Custom Pine scripts expose compiler-internal inputs that must never
      // be overridden, and their user inputs have opaque ids (in_0, in_1...)
      // whose human names only exist in the study's metaInfo. Build an
      // id/name lookup so callers can address inputs either way.
      var INTERNAL = { text: 1, pineId: 1, pineVersion: 1, pineFeatures: 1, __fast_calc: 1, __profile: 1 };
      var nameById = {};
      try {
        var model = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget.model().model();
        var sources = model.dataSources();
        for (var s = 0; s < sources.length; s++) {
          var src = sources[s];
          if (!src.id || String(src.id()) !== ${safeString(entity_id)}) continue;
          var mi = typeof src.metaInfo === 'function' ? src.metaInfo() : src._metaInfo;
          var miInputs = (mi && mi.inputs) || [];
          for (var m = 0; m < miInputs.length; m++) {
            if (miInputs[m].name) nameById[miInputs[m].id] = miInputs[m].name;
          }
          break;
        }
      } catch (e) { /* metaInfo lookup is best-effort; id matching still works */ }

      var overrideKeys = Object.keys(overrides);
      var updatedKeys = {};
      for (var i = 0; i < currentInputs.length; i++) {
        var id = currentInputs[i].id;
        if (INTERNAL[id]) continue;
        var nm = (nameById[id] || '').toLowerCase();
        for (var k = 0; k < overrideKeys.length; k++) {
          var key = overrideKeys[k];
          if (key === id || (nm && key.toLowerCase() === nm)) {
            currentInputs[i].value = overrides[key];
            updatedKeys[id] = overrides[key];
            break;
          }
        }
      }
      if (Object.keys(updatedKeys).length === 0) {
        var available = [];
        for (var a = 0; a < currentInputs.length; a++) {
          if (INTERNAL[currentInputs[a].id]) continue;
          available.push({ id: currentInputs[a].id, name: nameById[currentInputs[a].id] || null, value: currentInputs[a].value });
        }
        return { error: 'No input matched ' + JSON.stringify(overrideKeys) + '. Address inputs by id or name.', available_inputs: available };
      }
      study.setInputValues(currentInputs);
      return { updated_inputs: updatedKeys };
    })()
  `);

  if (result && result.error) {
    const err = new Error(result.error + (result.available_inputs ? ' Available: ' + JSON.stringify(result.available_inputs) : ''));
    throw err;
  }
  return { success: true, entity_id, updated_inputs: result.updated_inputs };
}

export async function toggleVisibility({ entity_id, visible }) {
  if (!entity_id) throw new Error('entity_id is required. Use chart_get_state to find study IDs.');
  if (typeof visible !== 'boolean') throw new Error('visible must be a boolean (true or false)');

  const result = await evaluate(`
    (function() {
      var chart = ${CHART_API};
      var study = chart.getStudyById(${safeString(entity_id)});
      if (!study) return { error: 'Study not found: ' + ${safeString(entity_id)} };
      study.setVisible(${visible});
      var actualVisible = study.isVisible();
      return { visible: actualVisible };
    })()
  `);

  if (result && result.error) throw new Error(result.error);
  return { success: true, entity_id, visible: result.visible };
}
