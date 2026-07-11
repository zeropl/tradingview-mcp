/**
 * Centralized UI text table for locale-tolerant matching.
 *
 * TradingView Desktop renders its UI in the account's language; on zh-Hans
 * installs every button/dialog string this server matches against is Chinese,
 * so English-only matching silently fails. Each key lists all known variants
 * (English first, then zh-Hans). Matching is additive: English behavior is
 * unchanged, Chinese variants extend it.
 *
 * zh-Hans strings marked "verified" were read from a live zh-Hans Desktop
 * 3.3.0 instance; the rest follow TradingView's published zh-Hans wording and
 * fail soft (a miss just means the English-only status quo for that key).
 *
 * pine.js keeps its inline bilingual matching (it predates this table and its
 * page-eval templates are riskier to touch); new call sites should use this.
 */

export const UI_TEXT = {
  save:            ['Save', '保存'],                                // verified
  saved:           ['Saved', '已保存'],
  add_to_chart:    ['Add to chart', '添加到图表'],
  save_and_add:    ['Save and add to chart', '保存并添加到图表'],     // verified
  update_on_chart: ['Update on chart', '在图表上更新'],
  publish_script:  ['Publish script', '发布脚本'],
  compile_errors:  ['error', '错误'],
  unsaved_version: ['Unsaved version', '未保存的版本'],
  open_script:     ['Open script', '打开脚本'],                      // verified
  create:          ['Create', '创建'],
  my_layout:       ['My layout', '我的布局'],
  new_tab:         ['New tab', '新标签页', '新标签'],
};

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** All known variants for a key. Throws on unknown keys to catch typos early. */
export function variants(key) {
  const v = UI_TEXT[key];
  if (!v) throw new Error(`locale: unknown UI text key "${key}"`);
  return v;
}

/**
 * Regex source matching any variant of a key, for embedding into page-eval
 * templates: `new RegExp(${JSON.stringify(regexSource('save'))}, 'i')` or an
 * inline literal via `/${regexSource('save')}/i`.
 */
export function regexSource(key) {
  return variants(key).map(escapeRegex).join('|');
}

/** Node-side check: does text contain any variant of key (case-insensitive)? */
export function textIncludes(key, text) {
  const t = String(text ?? '').toLowerCase();
  return variants(key).some(v => t.includes(v.toLowerCase()));
}

/** Node-side check: does text exactly equal any variant (case-insensitive)? */
export function textEquals(key, text) {
  const t = String(text ?? '').trim().toLowerCase();
  return variants(key).some(v => t === v.toLowerCase());
}
