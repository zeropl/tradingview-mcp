/**
 * Tests for src/core/locale.js — the centralized UI text table.
 * Pure unit, no TradingView Desktop required.
 *
 * Background: TradingView Desktop renders its UI in the account language.
 * English-only text matching (buttons, dialog placeholders, tab titles)
 * silently failed on zh-Hans installs; the locale table adds Chinese
 * variants without changing English behavior.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { UI_TEXT, variants, regexSource, textIncludes, textEquals } from '../src/core/locale.js';

describe('UI_TEXT table integrity', () => {
  it('every key maps to a non-empty array of non-empty strings', () => {
    for (const [key, list] of Object.entries(UI_TEXT)) {
      assert.ok(Array.isArray(list) && list.length >= 2, `${key} should have EN + zh variants`);
      for (const v of list) {
        assert.equal(typeof v, 'string');
        assert.ok(v.trim().length > 0, `${key} has an empty variant`);
      }
    }
  });

  it('first variant of every key is English', () => {
    for (const [key, list] of Object.entries(UI_TEXT)) {
      assert.ok(/^[\x20-\x7E]+$/.test(list[0]), `${key} first variant should be ASCII English`);
    }
  });

  it('variants() throws on unknown keys to catch typos', () => {
    assert.throws(() => variants('no_such_key'), /unknown UI text key/);
  });
});

describe('regexSource', () => {
  it('matches every variant of the key', () => {
    for (const key of Object.keys(UI_TEXT)) {
      const re = new RegExp(regexSource(key), 'i');
      for (const v of UI_TEXT[key]) {
        assert.ok(re.test(v), `${key} regex should match "${v}"`);
      }
    }
  });

  it('produces valid regex source even if variants held metacharacters', () => {
    // escapeRegex path: simulate by asserting no variant breaks compilation
    for (const key of Object.keys(UI_TEXT)) {
      assert.doesNotThrow(() => new RegExp(regexSource(key)));
    }
  });

  it('supports the anchored save-button pattern used by health.js uiState', () => {
    const src = regexSource('save');
    const re = new RegExp('^(' + src + ')(' + src + ')?$');
    assert.ok(re.test('Save'), 'plain English Save button');
    assert.ok(re.test('SaveSave'), 'duplicated-text Save button');
    assert.ok(re.test('保存'), 'zh-Hans Save button');
    assert.ok(re.test('保存保存'), 'duplicated-text zh-Hans Save button');
    assert.ok(!re.test('Save script'), 'must stay anchored');
  });
});

describe('node-side matchers', () => {
  it('textEquals matches EN and zh tab titles (tab.js new-tab detection)', () => {
    assert.ok(textEquals('new_tab', 'New tab'));
    assert.ok(textEquals('new_tab', '新标签页'));
    assert.ok(!textEquals('new_tab', 'TQQQ chart'));
    assert.ok(!textEquals('new_tab', ''));
    assert.ok(!textEquals('new_tab', null));
  });

  it('textIncludes is a substring match, textEquals is exact', () => {
    assert.ok(textIncludes('save_and_add', 'Click: Save and add to chart now'));
    assert.ok(textIncludes('save_and_add', '按钮：保存并添加到图表'));
    assert.ok(!textEquals('save_and_add', 'Click: Save and add to chart now'));
  });
});

describe('call-site integration (string templates build correctly)', () => {
  it('my_layout variants embed into a querySelector loop', () => {
    const placeholders = variants('my_layout');
    assert.ok(placeholders.includes('My layout'));
    // Selector strings must not contain quotes that would break embedding.
    for (const p of placeholders) assert.ok(!p.includes('"') && !p.includes("'"));
  });

  it('create-button regex used by tab.js matches EN and zh, anchored', () => {
    const re = new RegExp('^(' + regexSource('create') + ')$', 'i');
    assert.ok(re.test('Create'));
    assert.ok(re.test('创建'));
    assert.ok(!re.test('Create new layout'));
  });
});
