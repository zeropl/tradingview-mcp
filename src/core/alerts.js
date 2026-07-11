/**
 * Core alert logic.
 *
 * Alerts are created / listed / deleted through TradingView's pricealerts REST API
 * (https://pricealerts.tradingview.com) using the desktop app's authenticated session.
 * Requests are sent as text/plain so the browser does not issue a CORS preflight that
 * the endpoint rejects. The create/delete bodies must be wrapped in a `payload` object.
 */
import { evaluate, evaluateAsync, safeString, requireFinite } from '../connection.js';

// Map the tool's friendly condition names to TradingView's alert condition types.
const CONDITION_TYPE_MAP = {
  crossing: 'cross', cross: 'cross',
  greater_than: 'greater', greater: 'greater', above: 'greater', '>': 'greater',
  less_than: 'less', less: 'less', below: 'less', '<': 'less',
};

export async function create({ condition, price, message }) {
  const p = requireFinite(price, 'price');
  const condType = CONDITION_TYPE_MAP[String(condition || 'crossing').trim().toLowerCase()] || 'cross';

  return evaluate(`
    (function() {
      try {
        var ms = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget.model().mainSeries();
        var sym = (ms.proSymbol && ms.proSymbol()) || (ms.symbol && ms.symbol());
        if (!sym) return { success: false, error: 'Could not read current chart symbol from TradingView' };
        var price = ${JSON.stringify(p)};
        var condType = ${safeString(condType)};
        var msg = ${safeString(message || '')};
        if (!msg) {
          var verb = condType === 'greater' ? 'above' : (condType === 'less' ? 'below' : 'crossing');
          msg = sym.split(':').pop() + ' ' + verb + ' ' + price;
        }
        var cond = { type: condType, frequency: 'on_first_fire', series: [{ type: 'barset' }, { type: 'value', value: price }], resolution: '1' };
        var payload = {
          conditions: [cond],
          symbol: '={"symbol":"' + sym + '"}',
          resolution: '1',
          message: msg,
          sound_file: 'alert/fired', sound_duration: 0,
          popup: true, auto_deactivate: true,
          email: false, sms_over_email: false, mobile_push: true,
          web_hook: null, name: null,
          expiration: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
          active: true, ignore_warnings: true
        };
        var x = new XMLHttpRequest();
        x.open('POST', 'https://pricealerts.tradingview.com/create_alert', false);
        x.withCredentials = true;
        x.setRequestHeader('Content-Type', 'text/plain;charset=UTF-8');
        x.send(JSON.stringify({ payload: payload }));
        var data = {};
        try { data = JSON.parse(x.responseText); } catch (e) {}
        if (data.s === 'ok') {
          return { success: true, source: 'internal_api', symbol: sym, price: price, condition: condType, message: msg, alert_id: (data.r && data.r.alert_id) || null };
        }
        return { success: false, source: 'internal_api', error: (data.err && data.err.code) || data.errmsg || ('HTTP ' + x.status), response: (x.responseText || '').slice(0, 200) };
      } catch (e) {
        return { success: false, source: 'internal_api', error: e.message };
      }
    })()
  `);
}

export async function list() {
  // Use pricealerts REST API — returns structured data with alert_id, symbol, price, conditions
  const result = await evaluateAsync(`
    fetch('https://pricealerts.tradingview.com/list_alerts', { credentials: 'include' })
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (data.s !== 'ok' || !Array.isArray(data.r)) return { alerts: [], error: data.errmsg || 'Unexpected response' };
        return {
          alerts: data.r.map(function(a) {
            var sym = '';
            try { sym = JSON.parse(a.symbol.replace(/^=/, '')).symbol || a.symbol; } catch(e) { sym = a.symbol; }
            return {
              alert_id: a.alert_id,
              symbol: sym,
              type: a.type,
              message: a.message,
              active: a.active,
              condition: a.condition,
              resolution: a.resolution,
              created: a.create_time,
              last_fired: a.last_fire_time,
              expiration: a.expiration,
            };
          })
        };
      })
      .catch(function(e) { return { alerts: [], error: e.message }; })
  `);
  return { success: true, alert_count: result?.alerts?.length || 0, source: 'internal_api', alerts: result?.alerts || [], error: result?.error };
}

export async function deleteAlerts({ delete_all, alert_ids, alert_id } = {}) {
  // Resolve the set of alert ids to delete.
  let ids = [];
  if (Array.isArray(alert_ids)) ids = ids.concat(alert_ids);
  if (alert_id != null) ids.push(alert_id);
  if (delete_all) {
    const listed = await list();
    ids = (listed.alerts || []).map((a) => a.alert_id);
  }
  ids = ids.filter((x) => x != null);
  if (!ids.length) {
    return { success: false, source: 'internal_api', error: delete_all ? 'No alerts to delete.' : 'Provide delete_all: true or an alert_id to delete.' };
  }

  const result = await evaluate(`
    (function() {
      try {
        var x = new XMLHttpRequest();
        x.open('POST', 'https://pricealerts.tradingview.com/delete_alerts', false);
        x.withCredentials = true;
        x.setRequestHeader('Content-Type', 'text/plain;charset=UTF-8');
        x.send(JSON.stringify({ payload: { alert_ids: ${JSON.stringify(ids)} } }));
        var data = {}; try { data = JSON.parse(x.responseText); } catch (e) {}
        return { ok: data.s === 'ok', status: x.status, response: (x.responseText || '').slice(0, 200) };
      } catch (e) { return { ok: false, error: e.message }; }
    })()
  `);
  if (result && result.ok) {
    return { success: true, source: 'internal_api', deleted_count: ids.length, alert_ids: ids };
  }
  return { success: false, source: 'internal_api', alert_ids: ids, error: (result && (result.error || result.response)) || 'delete failed' };
}

/**
 * Creates an alert on a Pine study's alertcondition() (an "indicator alert").
 *
 * The study and its alert conditions are discovered from the live chart model
 * (metaInfo.plots entries of type 'alertcondition'; titles come from
 * metaInfo.styles). The payload mirrors what TradingView's own alert dialog
 * sends: conditions[0].type = 'alert_cond' with a series entry carrying the
 * study's pine_id / pine_version / input values.
 *
 * Pass list_only: true (or omit condition_filter) to enumerate the studies on
 * the chart that expose alert conditions, without creating anything.
 */
export async function createStudyAlert({ study_filter, condition_filter, frequency = 'on_bar_close', message, expiration_days = null, list_only = false } = {}) {
  const FREQS = ['on_first_fire', 'once_per_bar', 'on_bar_close', 'once_per_minute'];
  const freq = FREQS.includes(frequency) ? frequency : 'on_bar_close';
  const expIso = expiration_days ? new Date(Date.now() + expiration_days * 24 * 3600 * 1000).toISOString() : null;

  return evaluate(`
    (function() {
      try {
        var chartWidget = window.TradingViewApi._activeChartWidgetWV.value()._chartWidget;
        var model = chartWidget.model().model();
        var ms = model.mainSeries();
        var sym = (ms.proSymbol && ms.proSymbol()) || (ms.symbol && ms.symbol());
        if (!sym) return { success: false, error: 'Could not read current chart symbol' };
        var resolution = '1D';
        try { resolution = String(ms.interval()); } catch (e) {}
        var studyFilter = ${safeString((study_filter || '').toLowerCase())};
        var condFilter = ${safeString((condition_filter || '').toLowerCase())};
        var listOnly = ${JSON.stringify(!!list_only)} || !condFilter;

        var sources = model.dataSources();
        var catalog = [];
        var found = null;
        for (var i = 0; i < sources.length; i++) {
          var mi = null;
          try { mi = typeof sources[i].metaInfo === 'function' ? sources[i].metaInfo() : sources[i]._metaInfo; } catch (e) {}
          if (!mi || !mi.plots) continue;
          var conds = [];
          for (var p = 0; p < mi.plots.length; p++) {
            if (mi.plots[p].type !== 'alertcondition') continue;
            var st = mi.styles && mi.styles[mi.plots[p].id];
            conds.push({ id: mi.plots[p].id, title: (st && st.title) || mi.plots[p].id });
          }
          if (!conds.length) continue;
          var desc = mi.description || mi.shortDescription || '';
          catalog.push({ study: desc, conditions: conds.map(function(c) { return c.title; }) });
          if (!found && (!studyFilter || desc.toLowerCase().indexOf(studyFilter) !== -1)) {
            found = { mi: mi, desc: desc, conds: conds };
          }
        }
        if (listOnly) return { success: true, source: 'internal_api', studies: catalog };
        if (!found) return { success: false, error: 'No study with alertcondition() matched "' + studyFilter + '". Studies available: ' + JSON.stringify(catalog) };

        var cond = null;
        for (var c = 0; c < found.conds.length; c++) {
          if (found.conds[c].title.toLowerCase().indexOf(condFilter) !== -1) { cond = found.conds[c]; break; }
        }
        if (!cond) return { success: false, error: 'No alert condition matched "' + condFilter + '"', available: found.conds.map(function(x) { return x.title; }) };

        // Study input values: metaInfo defaults, skipping internal compiler fields.
        var inputs = { __fast_calc: false, __profile: false };
        for (var k = 0; k < (found.mi.inputs || []).length; k++) {
          var inp = found.mi.inputs[k];
          if (inp.id === 'text' || inp.id === 'pineId' || inp.id === 'pineVersion') continue;
          inputs[inp.id] = inp.defval;
        }

        var msg = ${safeString(message || '')} || (found.desc + ': ' + cond.title);
        var payload = {
          conditions: [{
            type: 'alert_cond',
            frequency: ${safeString(freq)},
            alert_cond_id: cond.id,
            series: [{
              type: 'study',
              study: 'Script@tv-scripting-101',
              offsets_by_plot: { plot_0: 0 },
              inputs: inputs,
              pine_id: found.mi.scriptIdPart,
              pine_version: String((found.mi.pine && found.mi.pine.version) || found.mi.pineVersion || '1.0')
            }],
            resolution: resolution
          }],
          symbol: '={"symbol":"' + sym + '"}',
          resolution: resolution,
          message: msg,
          sound_file: null, sound_duration: 0,
          popup: true, auto_deactivate: false,
          email: false, sms_over_email: false, mobile_push: true,
          web_hook: null, name: null,
          expiration: ${JSON.stringify(expIso)},
          active: true, ignore_warnings: true
        };
        var x = new XMLHttpRequest();
        x.open('POST', 'https://pricealerts.tradingview.com/create_alert', false);
        x.withCredentials = true;
        x.setRequestHeader('Content-Type', 'text/plain;charset=UTF-8');
        x.send(JSON.stringify({ payload: payload }));
        var data = {};
        try { data = JSON.parse(x.responseText); } catch (e) {}
        if (data.s === 'ok') {
          return { success: true, source: 'internal_api', study: found.desc, condition: cond.title, frequency: ${safeString(freq)}, message: msg, alert_id: (data.r && data.r.alert_id) || null };
        }
        return { success: false, source: 'internal_api', error: (data.err && data.err.code) || data.errmsg || ('HTTP ' + x.status), response: (x.responseText || '').slice(0, 200) };
      } catch (e) {
        return { success: false, source: 'internal_api', error: e.message };
      }
    })()
  `);
}
