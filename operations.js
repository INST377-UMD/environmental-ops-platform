const express = require('express');
const { loadEnvironment } = require('./environment');
const { evaluateRisk } = require('./risk');
const { siteColumns, withDatabase, requireJson, validId, databaseTimeout } = require('./database');

const router = express.Router({ mergeParams: true });
const statuses = ['OPEN', 'IN_PROGRESS', 'COMPLETED'];
const ruleColumns = 'id,site_id,metric,unit,comparison,threshold,severity';
const taskColumns = 'id,site_id,title,status,created_at,completed_at';

function validBody(body, fields) {
  return body && typeof body === 'object' && !Array.isArray(body) &&
    Object.keys(body).length > 0 && Object.keys(body).every((field) => fields.includes(field));
}

function validText(value, length) {
  return typeof value === 'string' && value.trim() && [...value.trim()].length <= length &&
    !/[\x00-\x1f\x7f]/.test(value.trim());
}

function validateThreshold(body) {
  if (!validBody(body, ['threshold']) || !Number.isFinite(body.threshold)) {
    return 'Send a finite numeric threshold in the metric’s unit.';
  }
  return null;
}

function validateTaskTitle(body) {
  if (!validBody(body, ['title']) || !validText(body.title, 160)) {
    return 'Task title must contain 1 to 160 characters.';
  }
  return null;
}

function validateTaskStatus(body) {
  if (!validBody(body, ['status']) || !statuses.includes(body.status)) {
    return 'Status must be OPEN, IN_PROGRESS, or COMPLETED.';
  }
  return null;
}

function validateWrite(validator) {
  return (req, res, next) => {
    const error = validator(req.body);
    if (error) return res.status(400).json({ error });
    next();
  };
}

function validateRecordId(name) {
  return (req, res, next) => {
    if (!validId(req.params[name])) return res.status(400).json({ error: 'Invalid record ID.' });
    next();
  };
}

async function loadSite(req, res, next) {
  const { data, error } = await req.database.from('monitored_sites')
    .select(siteColumns).eq('id', req.params.siteId).maybeSingle().abortSignal(databaseTimeout());
  if (error) throw error;
  if (!data) return res.status(404).json({ error: 'Site not found.' });
  req.site = data;
  next();
}

async function readRules(req) {
  const { data, error } = await req.database.from('environmental_risk_rules')
    .select(ruleColumns).eq('site_id', req.site.id).order('metric').order('id').abortSignal(databaseTimeout());
  if (error) throw error;
  return data;
}

router.get('/rules', withDatabase, loadSite, async (req, res) => {
  res.json({ rules: await readRules(req) });
});

router.patch('/rules/:ruleId', validateRecordId('ruleId'), requireJson, validateWrite(validateThreshold),
  withDatabase, async (req, res) => {
    const { data, error } = await req.database.from('environmental_risk_rules')
      .update({ threshold: req.body.threshold }).eq('site_id', req.params.siteId).eq('id', req.params.ruleId)
      .select(ruleColumns).maybeSingle().abortSignal(databaseTimeout());
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Rule not found for this site.' });
    res.json({ rule: data });
  });

router.get('/risk', withDatabase, loadSite, async (req, res) => {
  const rules = await readRules(req);
  const environment = rules.length ? await loadEnvironment(req.site) : {};
  const { severity, explanation } = evaluateRisk(rules, environment);
  res.json({ assessment: { severity, explanation } });
});

router.get('/tasks', withDatabase, loadSite, async (req, res) => {
  const { data, error } = await req.database.from('mitigation_tasks')
    .select(taskColumns).eq('site_id', req.site.id)
    .order('created_at', { ascending: false }).order('id').limit(100).abortSignal(databaseTimeout());
  if (error) throw error;
  res.json({ tasks: data });
});

router.post('/tasks', requireJson, validateWrite(validateTaskTitle), withDatabase, loadSite, async (req, res) => {
  const { data, error } = await req.database.from('mitigation_tasks')
    .insert({ title: req.body.title.trim(), site_id: req.site.id })
    .select(taskColumns).single().abortSignal(databaseTimeout());
  if (error) throw error;
  res.status(201).json({ task: data });
});

router.patch('/tasks/:taskId', validateRecordId('taskId'), requireJson, validateWrite(validateTaskStatus),
  withDatabase, async (req, res) => {
    const { data, error } = await req.database.from('mitigation_tasks')
      .update({ status: req.body.status }).eq('site_id', req.params.siteId).eq('id', req.params.taskId)
      .select(taskColumns).maybeSingle().abortSignal(databaseTimeout());
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Task not found for this site.' });
    res.json({ task: data });
  });

module.exports = router;
