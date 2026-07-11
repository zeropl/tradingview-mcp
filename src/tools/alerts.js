import { z } from 'zod';
import { jsonResult } from './_format.js';
import * as core from '../core/alerts.js';

export function registerAlertTools(server) {
  server.tool('alert_create', 'Create a price alert on the current chart symbol via TradingView\'s alert API', {
    condition: z.string().describe('Alert condition: "crossing", "greater_than", or "less_than"'),
    price: z.coerce.number().describe('Price level for the alert'),
    message: z.string().optional().describe('Alert message'),
  }, async ({ condition, price, message }) => {
    try { return jsonResult(await core.create({ condition, price, message })); }
    catch (err) { return jsonResult({ success: false, error: err.message }, true); }
  });

  server.tool('alert_create_study', 'Create an alert on a Pine indicator\'s alertcondition() (indicator alert). Omit condition to list the studies on the chart that expose alert conditions.', {
    study: z.string().optional().describe('Substring of the indicator name/title (e.g. "熔断哨兵"). Omit with no condition to list all.'),
    condition: z.string().optional().describe('Substring of the alertcondition title (e.g. "熔断触发"). Omit to list available conditions.'),
    frequency: z.enum(['on_first_fire', 'once_per_bar', 'on_bar_close', 'once_per_minute']).optional().describe('Trigger frequency (default on_bar_close)'),
    message: z.string().optional().describe('Alert message (defaults to "<study>: <condition>")'),
    expiration_days: z.coerce.number().optional().describe('Days until the alert expires. Omit for open-ended (paid plans); free plans may require a value.'),
  }, async ({ study, condition, frequency, message, expiration_days }) => {
    try { return jsonResult(await core.createStudyAlert({ study_filter: study, condition_filter: condition, frequency, message, expiration_days })); }
    catch (err) { return jsonResult({ success: false, error: err.message }, true); }
  });

  server.tool('alert_list', 'List active alerts', {}, async () => {
    try { return jsonResult(await core.list()); }
    catch (err) { return jsonResult({ success: false, error: err.message }, true); }
  });

  server.tool('alert_delete', 'Delete a specific alert by id, or all active alerts', {
    alert_id: z.coerce.number().optional().describe('Alert id to delete (from alert_list)'),
    delete_all: z.coerce.boolean().optional().describe('Delete all active alerts'),
  }, async ({ alert_id, delete_all }) => {
    try { return jsonResult(await core.deleteAlerts({ alert_id, delete_all })); }
    catch (err) { return jsonResult({ success: false, error: err.message }, true); }
  });
}
