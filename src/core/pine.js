/**
 * Core Pine Script logic — shared between MCP tools and CLI.
 * All functions accept plain options objects and return plain JS objects.
 * They throw on error (callers catch and format).
 */
import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { evaluate, evaluateAsync, getClient } from '../connection.js';

// CDP modifier bitmask: Alt=1, Ctrl=2, Meta=4, Shift=8.
// TradingView Desktop uses Cmd-based shortcuts on macOS.
const PRIMARY_MODIFIER = process.platform === 'darwin' ? 4 : 2;

// Dependency injection for unit tests (same pattern as chart.js/replay.js).
// Functions that take `_deps` shadow the module-level imports with these.
function _resolve(deps) {
  return {
    evaluate: deps?.evaluate || evaluate,
    evaluateAsync: deps?.evaluateAsync || evaluateAsync,
    getClient: deps?.getClient || getClient,
  };
}

// Focuses the visible Pine Monaco textarea so keyboard shortcuts dispatched
// via CDP actually reach the editor. Synthetic CDP mouse clicks do not move
// DOM focus, so without this the Cmd/Ctrl+Enter and Cmd/Ctrl+S fallbacks are
// no-ops whenever focus sits on <body>.
const FOCUS_EDITOR = `
  (function() {
    var eds = document.querySelectorAll('.monaco-editor.pine-editor-monaco');
    for (var i = 0; i < eds.length; i++) {
      var r = eds[i].getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        var ta = eds[i].querySelector('textarea');
        if (ta) { ta.focus(); return true; }
      }
    }
    return false;
  })()
`;

// Clicks the visible "Save"/"保存" button inside a modal dialog, e.g. the
// "Save script before adding?" prompt that blocks Add-to-chart for unsaved
// scripts. Returns true if a dialog button was clicked.
const CLICK_DIALOG_SAVE = `
  (function() {
    var btns = document.querySelectorAll('[role="dialog"] button, [class*="dialog"] button, [class*="modal"] button, [class*="popup"] button');
    for (var i = 0; i < btns.length; i++) {
      var t = btns[i].textContent.trim();
      if ((t === 'Save' || t === '保存') && btns[i].offsetParent !== null) {
        btns[i].click();
        return true;
      }
    }
    return false;
  })()
`;

// ── Monaco finder (injected into TV page) ──
// The page can hold more than one Pine Monaco instance (e.g. a stale editor
// left behind after the panel is re-docked between the right sidebar and the
// bottom panel). Always prefer the *visible* container/editor so reads and
// writes target what the user actually sees.
const FIND_MONACO = `
  (function findMonacoEditor() {
    function isVisible(node) {
      if (!node || node.offsetParent === null) return false;
      var r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }
    var containers = Array.prototype.slice.call(document.querySelectorAll('.monaco-editor.pine-editor-monaco'));
    if (containers.length === 0) return null;
    containers.sort(function(a, b) { return (isVisible(b) ? 1 : 0) - (isVisible(a) ? 1 : 0); });
    for (var c = 0; c < containers.length; c++) {
      var el = containers[c];
      var fiberKey;
      for (var i = 0; i < 20; i++) {
        if (!el) break;
        fiberKey = Object.keys(el).find(function(k) { return k.startsWith('__reactFiber$'); });
        if (fiberKey) break;
        el = el.parentElement;
      }
      if (!fiberKey) continue;
      var current = el[fiberKey];
      for (var d = 0; d < 15; d++) {
        if (!current) break;
        if (current.memoizedProps && current.memoizedProps.value && current.memoizedProps.value.monacoEnv) {
          var env = current.memoizedProps.value.monacoEnv;
          if (env.editor && typeof env.editor.getEditors === 'function') {
            var editors = env.editor.getEditors();
            if (editors.length > 0) {
              var chosen = null;
              for (var e = 0; e < editors.length; e++) {
                var node = editors[e].getDomNode && editors[e].getDomNode();
                if (node && isVisible(node)) { chosen = editors[e]; break; }
              }
              return { editor: chosen || editors[0], env: env };
            }
          }
        }
        current = current.return;
      }
    }
    return null;
  })()
`;

/**
 * Opens the Pine Editor panel and waits for Monaco to become available.
 * Returns true if editor is accessible, false on timeout.
 */
export async function ensurePineEditorOpen(_deps) {
  const { evaluate } = _resolve(_deps);
  const already = await evaluate(`
    (function() {
      var m = ${FIND_MONACO};
      return m !== null;
    })()
  `);
  if (already) return true;

  await evaluate(`
    (function() {
      var bwb = window.TradingView && window.TradingView.bottomWidgetBar;
      if (!bwb) return;
      if (typeof bwb.activateScriptEditorTab === 'function') bwb.activateScriptEditorTab();
      else if (typeof bwb.showWidget === 'function') bwb.showWidget('pine-editor');
    })()
  `);

  await evaluate(`
    (function() {
      var btn = document.querySelector('[aria-label="Pine"]')
        || document.querySelector('[data-name="pine-dialog-button"]');
      if (btn) btn.click();
    })()
  `);

  for (let i = 0; i < 50; i++) {
    await new Promise(r => setTimeout(r, 200));
    const ready = await evaluate(`(function() { return ${FIND_MONACO} !== null; })()`);
    if (ready) return true;
  }
  return false;
}

// ── Pure / offline functions ──

export function analyze({ source }) {
  const lines = source.split('\n');
  const diagnostics = [];

  let isV6 = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('//@version=6')) { isV6 = true; break; }
    if (trimmed.startsWith('//@version=')) break;
    if (trimmed === '' || trimmed.startsWith('//')) continue;
    break;
  }

  const arrays = new Map();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fromMatch = line.match(/(\w+)\s*=\s*array\.from\(([^)]*)\)/);
    if (fromMatch) {
      const name = fromMatch[1].trim();
      const args = fromMatch[2].trim();
      const size = args === '' ? 0 : args.split(',').length;
      arrays.set(name, { name, size, line: i + 1 });
      continue;
    }
    const newMatch = line.match(/(\w+)\s*=\s*array\.new(?:<\w+>|_\w+)\((\d+)?/);
    if (newMatch) {
      const name = newMatch[1].trim();
      const size = newMatch[2] !== undefined ? parseInt(newMatch[2], 10) : null;
      arrays.set(name, { name, size, line: i + 1 });
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const pattern = /array\.(get|set)\(\s*(\w+)\s*,\s*(-?\d+)/g;
    let match;
    while ((match = pattern.exec(line)) !== null) {
      const method = match[1];
      const arrName = match[2];
      const idx = parseInt(match[3], 10);
      const info = arrays.get(arrName);
      if (!info || info.size === null) continue;
      if (idx < 0 || idx >= info.size) {
        diagnostics.push({
          line: i + 1, column: match.index + 1,
          message: `array.${method}(${arrName}, ${idx}) — index ${idx} out of bounds (array size is ${info.size})`,
          severity: 'error',
        });
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const firstLastPattern = /(\w+)\.(first|last)\(\)/g;
    let match;
    while ((match = firstLastPattern.exec(line)) !== null) {
      const arrName = match[1];
      if (arrName === 'array') continue;
      const info = arrays.get(arrName);
      if (info && info.size === 0) {
        diagnostics.push({
          line: i + 1, column: match.index + 1,
          message: `${arrName}.${match[2]}() called on possibly empty array (declared with size 0)`,
          severity: 'warning',
        });
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.includes('strategy.entry') || trimmed.includes('strategy.close')) {
      let hasStrategyDecl = false;
      for (const l of lines) {
        if (l.trim().startsWith('strategy(')) { hasStrategyDecl = true; break; }
      }
      if (!hasStrategyDecl) {
        diagnostics.push({
          line: i + 1, column: 1,
          message: 'strategy.entry/close used but no strategy() declaration found — did you mean to use indicator()?',
          severity: 'error',
        });
        break;
      }
    }
  }

  if (!isV6 && source.includes('//@version=')) {
    const vMatch = source.match(/\/\/@version=(\d+)/);
    if (vMatch && parseInt(vMatch[1]) < 5) {
      diagnostics.push({
        line: 1, column: 1,
        message: `Script uses Pine v${vMatch[1]} — consider upgrading to v6 for latest features`,
        severity: 'info',
      });
    }
  }

  return {
    success: true,
    issue_count: diagnostics.length,
    diagnostics,
    note: diagnostics.length === 0 ? 'No static analysis issues found. Use pine_compile or pine_smart_compile for full server-side compilation check.' : undefined,
  };
}

export async function check({ source }) {
  const formData = new URLSearchParams();
  formData.append('source', source);

  const response = await fetch(
    'https://pine-facade.tradingview.com/pine-facade/translate_light?user_name=Guest&pine_id=00000000-0000-0000-0000-000000000000',
    {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'Referer': 'https://www.tradingview.com/',
      },
      body: formData,
    }
  );

  if (!response.ok) {
    throw new Error(`TradingView API returned ${response.status}: ${response.statusText}`);
  }

  const result = await response.json();
  const errors = [];
  const warnings = [];
  const inner = result?.result;

  if (inner) {
    if (inner.errors2 && inner.errors2.length > 0) {
      for (const e of inner.errors2) {
        errors.push({
          line: e.start?.line, column: e.start?.column,
          end_line: e.end?.line, end_column: e.end?.column,
          message: e.message,
        });
      }
    }
    if (inner.warnings2 && inner.warnings2.length > 0) {
      for (const w of inner.warnings2) {
        warnings.push({ line: w.start?.line, column: w.start?.column, message: w.message });
      }
    }
  }

  if (result.error && typeof result.error === 'string') {
    errors.push({ message: result.error });
  }

  const compiled = errors.length === 0;
  return {
    success: true,
    compiled,
    error_count: errors.length,
    warning_count: warnings.length,
    errors: errors.length > 0 ? errors : undefined,
    warnings: warnings.length > 0 ? warnings : undefined,
    note: compiled ? 'Pine Script compiled successfully.' : undefined,
  };
}

// ── Functions requiring TradingView connection ──

export async function getSource() {
  const editorReady = await ensurePineEditorOpen();
  if (!editorReady) throw new Error('Could not open Pine Editor or Monaco not found in React fiber tree.');

  const source = await evaluate(`
    (function() {
      var m = ${FIND_MONACO};
      if (!m) return null;
      return m.editor.getValue();
    })()
  `);

  if (source === null || source === undefined) {
    throw new Error('Monaco editor found but getValue() returned null.');
  }

  return { success: true, source, line_count: source.split('\n').length, char_count: source.length };
}

// Backups larger than this are written to a temp file instead of being
// returned inline (keeps MCP responses small for big scripts).
const BACKUP_INLINE_LIMIT = 8000;

export async function setSource({ source, _deps }) {
  const { evaluate } = _resolve(_deps);
  const editorReady = await ensurePineEditorOpen(_deps);
  if (!editorReady) throw new Error('Could not open Pine Editor.');

  // Read the old buffer and replace it in one page-side step, so the backup
  // can never miss an edit that lands between a separate read and write.
  const escaped = JSON.stringify(source);
  const result = await evaluate(`
    (function() {
      var m = ${FIND_MONACO};
      if (!m) return null;
      var prev = m.editor.getValue();
      m.editor.setValue(${escaped});
      return { prev: prev };
    })()
  `);

  if (!result) throw new Error('Monaco found but setValue() failed.');

  const prev = typeof result.prev === 'string' ? result.prev : '';
  const out = { success: true, lines_set: source.split('\n').length };

  // Always hand the overwritten source back to the caller — setSource is the
  // only way source is lost when the editor held something unsaved.
  if (prev === source) {
    out.previous_source_unchanged = true;
  } else if (prev.length <= BACKUP_INLINE_LIMIT) {
    out.previous_source = prev;
  } else {
    out.previous_source_chars = prev.length;
    try {
      const dir = join(tmpdir(), 'tradingview-mcp-cn-backups');
      mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const file = join(dir, `pine-source-${stamp}-${process.pid}.pine`);
      writeFileSync(file, prev, 'utf8');
      out.previous_source_path = file;
    } catch (err) {
      // Never lose the backup: fall back to inline if the temp write fails.
      out.previous_source = prev;
      out.backup_write_error = err.message;
    }
  }
  return out;
}

export async function compile() {
  const editorReady = await ensurePineEditorOpen();
  if (!editorReady) throw new Error('Could not open Pine Editor.');

  const clicked = await evaluate(`
    (function() {
      var btns = document.querySelectorAll('button');
      var fallback = null;
      var saveBtn = null;
      for (var i = 0; i < btns.length; i++) {
        if (btns[i].offsetParent === null) continue;
        var text = btns[i].textContent.trim();
        if (/save and add to chart/i.test(text) || text.indexOf('保存并添加到图表') !== -1) {
          btns[i].click();
          return 'Save and add to chart';
        }
        if (!fallback && (/^(Add to chart|Update on chart)/i.test(text) || text.indexOf('添加到图表') !== -1 || text.indexOf('更新于图表') !== -1)) {
          fallback = btns[i];
        }
        if (!saveBtn && btns[i].className.indexOf('saveButton') !== -1) {
          saveBtn = btns[i];
        }
      }
      if (fallback) { fallback.click(); return fallback.textContent.trim(); }
      if (saveBtn) { saveBtn.click(); return 'Pine Save'; }
      return null;
    })()
  `);

  if (!clicked) {
    await evaluate(FOCUS_EDITOR);
    const c = await getClient();
    await c.Input.dispatchKeyEvent({ type: 'keyDown', modifiers: PRIMARY_MODIFIER, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await c.Input.dispatchKeyEvent({ type: 'keyUp', key: 'Enter', code: 'Enter' });
  }

  // Add-to-chart on an unsaved script pops a "save first" dialog — confirm it.
  await new Promise(r => setTimeout(r, 800));
  const dialogSaved = await evaluate(CLICK_DIALOG_SAVE);

  await new Promise(r => setTimeout(r, 2000));
  return { success: true, button_clicked: clicked || 'keyboard_shortcut', save_dialog_confirmed: dialogSaved === true, source: 'dom_fallback' };
}

export async function getErrors() {
  const editorReady = await ensurePineEditorOpen();
  if (!editorReady) throw new Error('Could not open Pine Editor.');

  const errors = await evaluate(READ_MARKERS_JS);

  return {
    success: true,
    has_errors: errors?.length > 0,
    error_count: errors?.length || 0,
    errors: errors || [],
  };
}

export async function save() {
  const editorReady = await ensurePineEditorOpen();
  if (!editorReady) throw new Error('Could not open Pine Editor.');

  await evaluate(FOCUS_EDITOR);
  const c = await getClient();
  await c.Input.dispatchKeyEvent({ type: 'keyDown', modifiers: PRIMARY_MODIFIER, key: 's', code: 'KeyS', windowsVirtualKeyCode: 83 });
  await c.Input.dispatchKeyEvent({ type: 'keyUp', key: 's', code: 'KeyS' });
  await new Promise(r => setTimeout(r, 800));

  // Handle "Save Script" name dialog that appears for new/unsaved scripts
  const dialogHandled = await evaluate(CLICK_DIALOG_SAVE);

  if (dialogHandled) await new Promise(r => setTimeout(r, 500));

  return { success: true, action: dialogHandled ? 'saved_with_dialog' : 'Ctrl+S_dispatched' };
}

export async function getConsole() {
  const editorReady = await ensurePineEditorOpen();
  if (!editorReady) throw new Error('Could not open Pine Editor.');

  const entries = await evaluate(`
    (function() {
      var results = [];
      var rows = document.querySelectorAll('[class*="consoleRow"], [class*="log-"], [class*="consoleLine"]');
      if (rows.length === 0) {
        var bottomArea = document.querySelector('[class*="layout__area--bottom"]')
          || document.querySelector('[class*="bottom-widgetbar-content"]');
        if (bottomArea) {
          rows = bottomArea.querySelectorAll('[class*="message"], [class*="log"], [class*="console"]');
        }
      }
      if (rows.length === 0) {
        var pinePanel = document.querySelector('.pine-editor-container')
          || document.querySelector('[class*="pine-editor"]')
          || document.querySelector('[class*="layout__area--bottom"]');
        if (pinePanel) {
          var allSpans = pinePanel.querySelectorAll('span, div');
          for (var s = 0; s < allSpans.length; s++) {
            var txt = allSpans[s].textContent.trim();
            if (/^\\d{2}:\\d{2}:\\d{2}/.test(txt) || /error|warning|info/i.test(allSpans[s].className)) {
              rows = Array.from(rows || []);
              rows.push(allSpans[s]);
            }
          }
        }
      }
      for (var i = 0; i < rows.length; i++) {
        var text = rows[i].textContent.trim();
        if (!text) continue;
        var ts = null;
        var tsMatch = text.match(/^(\\d{4}-\\d{2}-\\d{2}\\s+)?\\d{2}:\\d{2}:\\d{2}/);
        if (tsMatch) ts = tsMatch[0];
        var type = 'info';
        var cls = rows[i].className || '';
        if (/error/i.test(cls) || /error/i.test(text.substring(0, 30))) type = 'error';
        else if (/compil/i.test(text.substring(0, 40))) type = 'compile';
        else if (/warn/i.test(cls)) type = 'warning';
        results.push({ timestamp: ts, type: type, message: text });
      }
      return results;
    })()
  `);

  return { success: true, entries: entries || [], entry_count: entries?.length || 0 };
}

// Clicks the Pine editor's compile button, preferring "Save and add to chart".
// Shared by smartCompile() and deploy(). Returns the clicked label or null.
const COMPILE_BUTTONS_JS = `
  (function() {
    var btns = document.querySelectorAll('button');
    var addBtn = null;
    var updateBtn = null;
    var saveBtn = null;
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].offsetParent === null) continue;
      var text = btns[i].textContent.trim();
      if (/save and add to chart/i.test(text) || text.indexOf('保存并添加到图表') !== -1) {
        btns[i].click();
        return 'Save and add to chart';
      }
      if (!addBtn && (/^add to chart$/i.test(text) || text.indexOf('添加到图表') !== -1)) addBtn = btns[i];
      if (!updateBtn && (/^update on chart$/i.test(text) || text.indexOf('更新于图表') !== -1)) updateBtn = btns[i];
      if (!saveBtn && btns[i].className.indexOf('saveButton') !== -1) saveBtn = btns[i];
    }
    if (addBtn) { addBtn.click(); return 'Add to chart'; }
    if (updateBtn) { updateBtn.click(); return 'Update on chart'; }
    if (saveBtn) { saveBtn.click(); return 'Pine Save'; }
    return null;
  })()
`;

// Reads Monaco compile markers ({line, column, message, severity}).
// Monaco severity: 8 = error, 4 = warning, 2 = info, 1 = hint.
const READ_MARKERS_JS = `
  (function() {
    var m = ${FIND_MONACO};
    if (!m) return [];
    var model = m.editor.getModel();
    if (!model) return [];
    var markers = m.env.editor.getModelMarkers({ resource: model.uri });
    return markers.map(function(mk) {
      return { line: mk.startLineNumber, column: mk.startColumn, message: mk.message, severity: mk.severity };
    });
  })()
`;

export async function smartCompile() {
  const editorReady = await ensurePineEditorOpen();
  if (!editorReady) throw new Error('Could not open Pine Editor.');

  const studiesBefore = await evaluate(`
    (function() {
      try {
        var chart = window.TradingViewApi._activeChartWidgetWV.value();
        if (chart && typeof chart.getAllStudies === 'function') return chart.getAllStudies().length;
      } catch(e) {}
      return null;
    })()
  `);

  const buttonClicked = await evaluate(COMPILE_BUTTONS_JS);

  if (!buttonClicked) {
    await evaluate(FOCUS_EDITOR);
    const c = await getClient();
    await c.Input.dispatchKeyEvent({ type: 'keyDown', modifiers: PRIMARY_MODIFIER, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await c.Input.dispatchKeyEvent({ type: 'keyUp', key: 'Enter', code: 'Enter' });
  }

  // Add-to-chart on an unsaved script pops a "save first" dialog — confirm it.
  await new Promise(r => setTimeout(r, 800));
  const dialogSaved = await evaluate(CLICK_DIALOG_SAVE);

  await new Promise(r => setTimeout(r, 2500));

  const errors = await evaluate(READ_MARKERS_JS);

  const studiesAfter = await evaluate(`
    (function() {
      try {
        var chart = window.TradingViewApi._activeChartWidgetWV.value();
        if (chart && typeof chart.getAllStudies === 'function') return chart.getAllStudies().length;
      } catch(e) {}
      return null;
    })()
  `);

  const studyAdded = (studiesBefore !== null && studiesAfter !== null) ? studiesAfter > studiesBefore : null;

  return {
    success: true,
    button_clicked: buttonClicked || 'keyboard_shortcut',
    save_dialog_confirmed: dialogSaved === true,
    has_errors: errors?.length > 0,
    errors: errors || [],
    study_added: studyAdded,
  };
}

// Runs a TradingView-registered Monaco action by id suffix (e.g.
// 'save.script', 'add.to.chart' — full ids look like
// 'vs.editor.ICodeEditor:1:save.script'). More reliable than hunting for
// header buttons: some desktop layouts hide the Pine editor header entirely,
// and the action ids are locale-independent. Returns the action id or false.
function triggerEditorActionJS(idSuffix) {
  return `
    (function() {
      var m = ${FIND_MONACO};
      if (!m || !m.editor || typeof m.editor.getSupportedActions !== 'function') return false;
      var acts = m.editor.getSupportedActions();
      for (var i = 0; i < acts.length; i++) {
        if (acts[i].id && acts[i].id.indexOf(${JSON.stringify(idSuffix)}) !== -1) {
          acts[i].run();
          return acts[i].id;
        }
      }
      return false;
    })()
  `;
}

// Reads recalculation status of every study on the chart. Studies expose
// isLoading()/isFailed()/isCompleted(); status() carries error details.
const READ_STUDY_STATUSES_JS = `
  (function() {
    try {
      var chart = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget;
      var sources = chart.model().model().dataSources();
      var out = [];
      for (var i = 0; i < sources.length; i++) {
        var s = sources[i];
        if (!s.metaInfo || typeof s.isLoading !== 'function') continue;
        var meta = null;
        try { meta = s.metaInfo(); } catch (e) { continue; }
        var name = meta.description || meta.shortDescription || '';
        if (!name) continue;
        var st = null;
        try { st = s.status(); } catch (e) {}
        out.push({
          name: name,
          loading: !!s.isLoading(),
          failed: typeof s.isFailed === 'function' ? !!s.isFailed() : false,
          completed: typeof s.isCompleted === 'function' ? !!s.isCompleted() : null,
          error: st && (st.error || st.errorDescription) ? String(st.error || st.errorDescription) : null,
        });
      }
      return out;
    } catch (e) { return null; }
  })()
`;

const READ_EDITOR_VALUE_JS = `
  (function() {
    var m = ${FIND_MONACO};
    return m ? m.editor.getValue() : null;
  })()
`;

/**
 * Save → add/update on chart → wait until the study actually finished
 * recalculating. Replaces the "compile, sleep blindly, read labels to verify"
 * pipeline callers had to hand-roll: deploy() only returns once the chart
 * study is recomputed (deploy_status 'ok'), the compile failed
 * ('compile_error'), the study errored at runtime ('study_error'), or
 * timeout_ms elapsed ('timeout').
 */
export async function deploy({ timeout_ms, poll_interval_ms, dialog_wait_ms, _deps } = {}) {
  const { evaluate, getClient } = _resolve(_deps);
  const timeoutMs = Math.min(Math.max(timeout_ms || 30000, 1000), 120000);
  const pollMs = Math.max(poll_interval_ms || 500, 10);
  const dialogMs = Math.max(dialog_wait_ms ?? 800, 0);

  const editorReady = await ensurePineEditorOpen(_deps);
  if (!editorReady) throw new Error('Could not open Pine Editor.');

  // The declared title identifies "our" study among everything on the chart.
  let scriptTitle = null;
  try {
    const src = await evaluate(READ_EDITOR_VALUE_JS);
    const m = typeof src === 'string' ? src.match(/(?:indicator|strategy|library)\s*\(\s*(['"])((?:\\.|(?!\1).)*)\1/) : null;
    if (m) scriptTitle = m[2];
  } catch { /* title targeting is best-effort */ }

  // 1. Save. Monaco's registered action works even in layouts without header
  // buttons; keyboard Cmd/Ctrl+S is the fallback.
  let saveTrigger = await evaluate(triggerEditorActionJS('save.script'));
  if (!saveTrigger) {
    await evaluate(FOCUS_EDITOR);
    const c = await getClient();
    await c.Input.dispatchKeyEvent({ type: 'keyDown', modifiers: PRIMARY_MODIFIER, key: 's', code: 'KeyS', windowsVirtualKeyCode: 83 });
    await c.Input.dispatchKeyEvent({ type: 'keyUp', key: 's', code: 'KeyS' });
    saveTrigger = 'keyboard_shortcut';
  }
  await new Promise(r => setTimeout(r, dialogMs));
  // First-time saves pop a "Save script" name dialog — confirm it.
  const saveDialog = await evaluate(CLICK_DIALOG_SAVE);

  // 2. Add / update on chart: visible button → Monaco action → keyboard.
  let compileTrigger = await evaluate(COMPILE_BUTTONS_JS);
  if (!compileTrigger) {
    const actionId = await evaluate(triggerEditorActionJS('add.to.chart'));
    if (actionId) compileTrigger = 'monaco_action:' + actionId;
  }
  if (!compileTrigger) {
    await evaluate(FOCUS_EDITOR);
    const c = await getClient();
    await c.Input.dispatchKeyEvent({ type: 'keyDown', modifiers: PRIMARY_MODIFIER, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await c.Input.dispatchKeyEvent({ type: 'keyUp', key: 'Enter', code: 'Enter' });
    compileTrigger = 'keyboard_shortcut';
  }
  await new Promise(r => setTimeout(r, dialogMs));
  // Add-to-chart on an unsaved script pops a "save first" dialog — confirm it.
  const addDialog = await evaluate(CLICK_DIALOG_SAVE);

  // 3. Poll until our study settles. Completion = two consecutive clean polls
  // after we either saw it loading or gave the recalc a 2s head start (fast
  // recalcs can finish between polls without ever being observed as loading).
  const started = Date.now();
  let outcome = 'timeout';
  let hardErrors = [];
  let studies = [];
  let sawLoading = false;
  let settledPolls = 0;
  while (Date.now() - started < timeoutMs) {
    const markers = (await evaluate(READ_MARKERS_JS)) || [];
    hardErrors = markers.filter(e => e.severity >= 8);
    if (hardErrors.length > 0) { outcome = 'compile_error'; break; }

    studies = (await evaluate(READ_STUDY_STATUSES_JS)) || [];
    const targeted = scriptTitle ? studies.filter(s => s.name === scriptTitle) : [];
    const scope = targeted.length > 0 ? targeted : studies;
    if (targeted.some(s => s.failed)) { outcome = 'study_error'; break; }
    if (scope.some(s => s.loading)) {
      sawLoading = true;
      settledPolls = 0;
    } else {
      settledPolls++;
      if (settledPolls >= 2 && (sawLoading || Date.now() - started >= 2000)) { outcome = 'ok'; break; }
    }
    await new Promise(r => setTimeout(r, pollMs));
  }

  const targetStudies = scriptTitle ? studies.filter(s => s.name === scriptTitle) : [];
  const targetFound = scriptTitle ? targetStudies.length > 0 : null;
  return {
    success: outcome === 'ok',
    deploy_status: outcome,
    save_trigger: saveTrigger,
    compile_trigger: compileTrigger,
    save_dialog_confirmed: saveDialog === true || addDialog === true,
    target_study: scriptTitle,
    target_study_found: targetFound,
    elapsed_ms: Date.now() - started,
    ...(outcome === 'compile_error' && { errors: hardErrors }),
    ...(outcome === 'study_error' && { failed_studies: targetStudies.filter(s => s.failed) }),
    ...(outcome === 'timeout' && { studies, note: `Study did not settle within ${timeoutMs}ms — check the chart manually (data_get_pine_labels / capture_screenshot).` }),
    ...(outcome === 'ok' && targetFound === false && { note: 'Deployed and chart settled, but no study matching the script title was found — verify the chart manually.' }),
  };
}

// ── Editor↔script binding detection ──
// The Pine editor persists its working state to localStorage per dock:
// 'bottom_last_edited_script' (bottom panel) / 'last_edited_script' (right
// sidebar), keyed by username. A `scriptIdPart` in that entry means the editor
// is bound to a SAVED cloud script — setValue() would keep that binding, so the
// next save/compile silently overwrites the saved script in place. This is
// locale-independent, unlike scraping the header for "Unsaved version" text.
const READ_EDITOR_BINDING = `
  (function() {
    function isVisible(node) {
      if (!node || node.offsetParent === null) return false;
      var r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }
    var eds = document.querySelectorAll('.monaco-editor.pine-editor-monaco');
    var vis = null;
    for (var i = 0; i < eds.length; i++) { if (isVisible(eds[i])) { vis = eds[i]; break; } }
    var dock = 'unknown';
    var n = vis;
    while (n) {
      var cls = (typeof n.className === 'string') ? n.className : '';
      if (cls.indexOf('bottom-widgetbar-content') !== -1) { dock = 'bottom'; break; }
      if (cls.indexOf('widgetbar-widget') !== -1) { dock = 'side'; break; }
      n = n.parentElement;
    }
    // Only the visible editor's own key is authoritative; when the dock is
    // unknown, check both and treat any binding as bound (fail safe).
    var keys = dock === 'bottom' ? ['bottom_last_edited_script']
             : dock === 'side' ? ['last_edited_script']
             : ['bottom_last_edited_script', 'last_edited_script'];
    var name = null, storageKey = null;
    for (var k = 0; k < keys.length; k++) {
      var raw = null;
      try { raw = localStorage.getItem(keys[k]); } catch (e) {}
      if (!raw) continue;
      try {
        var byUser = JSON.parse(raw);
        var users = Object.keys(byUser);
        for (var u = 0; u < users.length; u++) {
          var entry = byUser[users[u]];
          if (entry && entry.scriptIdPart) {
            return { bound: true, script_id: entry.scriptIdPart,
                     script_name: entry.scriptName || entry.scriptTitle || null,
                     storage_key: keys[k], dock: dock };
          }
          if (entry && !name) { name = entry.scriptName || null; storageKey = keys[k]; }
        }
      } catch (e) {}
    }
    return { bound: false, script_name: name, storage_key: storageKey, dock: dock };
  })()
`;

// Clicks a visible menu item whose text matches the given pattern. TradingView
// renders menus in portals, so search the whole document.
function clickMenuItemJS(pattern) {
  return `
    (function() {
      var re = new RegExp(${JSON.stringify(pattern)}, 'i');
      var items = document.querySelectorAll('[role="menuitem"], [data-name="menu-inner"] [class*="item"], [class*="menuItem"], [class*="dropdown"] [class*="item"]');
      for (var i = 0; i < items.length; i++) {
        var el = items[i];
        if (el.offsetParent === null) continue;
        var t = (el.textContent || '').trim();
        if (t && t.length < 60 && re.test(t)) { el.click(); return t; }
      }
      return null;
    })()
  `;
}

// Clicks the Pine editor's "Open script" dropdown (the entry point of the
// "Open script → Create new" menu). Some layouts (e.g. macOS desktop bottom
// panel) hide the editor header entirely — then this returns false.
const CLICK_OPEN_SCRIPT_MENU = `
  (function() {
    var re = /打开脚本|Open script/i;
    var els = document.querySelectorAll('button, [role="button"], [data-name="open-script"]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.offsetParent === null) continue;
      var label = (el.getAttribute('aria-label') || '') + '|' + (el.getAttribute('data-tooltip') || '') + '|' + (el.getAttribute('title') || '') + '|' + (el.textContent || '').trim().slice(0, 60);
      if (re.test(label) || el.getAttribute('data-name') === 'open-script') { el.click(); return true; }
    }
    return false;
  })()
`;

// Best-effort menu cleanup after a failed flow (Escape + outside click).
const CLOSE_ANY_MENU = `
  (function() {
    try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); } catch (e) {}
    try { document.body.click(); } catch (e) {}
    return true;
  })()
`;

// Drives "Open script → Create new → <type>" and verifies the editor was
// actually rebound to a fresh script. Returns { created, reason }.
async function createNewViaMenu({ type, evaluate }) {
  const typePattern = { indicator: '指标|Indicator', strategy: '策略|Strategy', library: '库(?!存)|Library' }[type] || '指标|Indicator';

  const beforeSource = await evaluate(`
    (function() {
      var m = ${FIND_MONACO};
      return m ? m.editor.getValue() : null;
    })()
  `);

  const opened = await evaluate(CLICK_OPEN_SCRIPT_MENU);
  if (!opened) {
    return { created: false, reason: 'No "Open script / 打开脚本" menu button was found — this TradingView layout hides the Pine Editor header.' };
  }

  // "Create new" item (may itself open a type submenu).
  let createClicked = null;
  for (let i = 0; i < 10 && !createClicked; i++) {
    await new Promise(r => setTimeout(r, 200));
    createClicked = await evaluate(clickMenuItemJS('创建新的|新建|Create new'));
  }
  if (!createClicked) {
    await evaluate(CLOSE_ANY_MENU);
    return { created: false, reason: 'The "Create new / 创建新的" menu item did not appear.' };
  }

  // Type submenu (indicator / strategy / library). If the "Create new" click
  // already created the script directly, this just finds nothing — fine.
  let typeClicked = null;
  for (let i = 0; i < 5 && !typeClicked; i++) {
    await new Promise(r => setTimeout(r, 200));
    typeClicked = await evaluate(clickMenuItemJS(typePattern));
  }

  // Verify: the binding is gone or the buffer content actually changed.
  for (let i = 0; i < 10; i++) {
    await new Promise(r => setTimeout(r, 300));
    const binding = await evaluate(READ_EDITOR_BINDING);
    if (binding && binding.bound === false) return { created: true };
    const source = await evaluate(`
      (function() {
        var m = ${FIND_MONACO};
        return m ? m.editor.getValue() : null;
      })()
    `);
    if (source !== null && beforeSource !== null && source !== beforeSource) return { created: true };
  }
  await evaluate(CLOSE_ANY_MENU);
  return { created: false, reason: 'The menu was clicked but the editor still appears bound to the saved script.' };
}

export async function newScript({ type, _deps } = {}) {
  const { evaluate } = _resolve(_deps);
  const editorReady = await ensurePineEditorOpen(_deps);
  if (!editorReady) throw new Error('Could not open Pine Editor.');

  // Guard against in-place overwrite: if the editor is bound to a saved cloud
  // script, setValue() keeps that binding and the next save/compile rewrites
  // the saved script (and every chart study using it). This actually happened —
  // a user's saved script was clobbered and had to be restored from pine-facade
  // version history. Create a REAL new script via the menu, or refuse.
  const binding = (await evaluate(READ_EDITOR_BINDING)) || { bound: false };
  if (binding.bound) {
    const menuResult = await createNewViaMenu({ type, evaluate });
    if (!menuResult.created) {
      const name = binding.script_name || binding.script_id;
      throw new Error(
        `Refusing to reuse the current editor: it is bound to the saved script "${name}", ` +
        'so injecting a new template here would make the next save/compile overwrite that script in the cloud. ' +
        `Automated "Open script → Create new" failed: ${menuResult.reason} ` +
        'Create a new script manually in TradingView (Open script → Create new), then retry pine_new.'
      );
    }
    return { success: true, type, action: 'new_script_created_via_menu', previous_script: binding.script_name || binding.script_id };
  }

  const typeMap = { indicator: 'indicator', strategy: 'strategy', library: 'library' };
  const templates = {
    indicator: '//@version=6\nindicator("My script")\nplot(close)',
    strategy: '//@version=6\nstrategy("My strategy", overlay=true)\n',
    library: '//@version=6\n// @description TODO: add library description here\nlibrary("MyLibrary")\n',
  };

  const template = templates[type] || templates.indicator;

  // Editor holds an unsaved/untitled buffer — safe to just set the template.
  const escaped = JSON.stringify(template);
  const set = await evaluate(`
    (function() {
      var m = ${FIND_MONACO};
      if (!m) return false;
      m.editor.setValue(${escaped});
      return true;
    })()
  `);

  if (!set) throw new Error('Monaco editor not found. Ensure Pine Editor is open.');

  return { success: true, type, action: 'new_script_created', template: typeMap[type] };
}

export async function openScript({ name }) {
  const editorReady = await ensurePineEditorOpen();
  if (!editorReady) throw new Error('Could not open Pine Editor.');

  const escapedName = JSON.stringify(name.toLowerCase());

  const result = await evaluateAsync(`
    (function() {
      var target = ${escapedName};
      return fetch('https://pine-facade.tradingview.com/pine-facade/list/?filter=saved', { credentials: 'include' })
        .then(function(r) { return r.json(); })
        .then(function(scripts) {
          if (!Array.isArray(scripts)) return {error: 'pine-facade returned unexpected data'};
          var match = null;
          for (var i = 0; i < scripts.length; i++) {
            var sn = (scripts[i].scriptName || '').toLowerCase();
            var st = (scripts[i].scriptTitle || '').toLowerCase();
            if (sn === target || st === target) { match = scripts[i]; break; }
          }
          if (!match) {
            for (var j = 0; j < scripts.length; j++) {
              var sn2 = (scripts[j].scriptName || '').toLowerCase();
              var st2 = (scripts[j].scriptTitle || '').toLowerCase();
              if (sn2.indexOf(target) !== -1 || st2.indexOf(target) !== -1) { match = scripts[j]; break; }
            }
          }
          if (!match) return {error: 'Script "' + target + '" not found. Use pine_list_scripts to see available scripts.'};

          var id = match.scriptIdPart;
          var ver = match.version || 1;
          return fetch('https://pine-facade.tradingview.com/pine-facade/get/' + id + '/' + ver, { credentials: 'include' })
            .then(function(r2) { return r2.json(); })
            .then(function(data) {
              var source = data.source || '';
              if (!source) return {error: 'Script source is empty', name: match.scriptName || match.scriptTitle};
              var m = ${FIND_MONACO};
              if (m) {
                m.editor.setValue(source);
                return {success: true, name: match.scriptName || match.scriptTitle, id: id, lines: source.split('\\n').length};
              }
              return {error: 'Monaco editor not found to inject source', name: match.scriptName || match.scriptTitle};
            });
        })
        .catch(function(e) { return {error: e.message}; });
    })()
  `);

  if (result?.error) {
    throw new Error(result.error);
  }

  return { success: true, name: result.name, script_id: result.id, lines: result.lines, source: 'internal_api', opened: true };
}

export async function listScripts() {
  const scripts = await evaluateAsync(`
    fetch('https://pine-facade.tradingview.com/pine-facade/list/?filter=saved', { credentials: 'include' })
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (!Array.isArray(data)) return {scripts: [], error: 'Unexpected response from pine-facade'};
        return {
          scripts: data.map(function(s) {
            return {
              id: s.scriptIdPart || null,
              name: s.scriptName || s.scriptTitle || 'Untitled',
              title: s.scriptTitle || null,
              version: s.version || null,
              modified: s.modified || null,
            };
          })
        };
      })
      .catch(function(e) { return {scripts: [], error: e.message}; })
  `);

  return {
    success: true,
    scripts: scripts?.scripts || [],
    count: scripts?.scripts?.length || 0,
    source: 'internal_api',
    error: scripts?.error,
  };
}
