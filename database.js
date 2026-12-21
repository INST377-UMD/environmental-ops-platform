const express = require('express');

const siteColumns = 'id,name,latitude,longitude,timezone,created_at';
const parseBody = express.json({ limit: '4kb' });
let supabase;

function getSupabase() {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY?.startsWith('sb_secret_')) return null;

  if (!supabase) {
    const { createClient } = require('@supabase/supabase-js');
    supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return supabase;
}

function withDatabase(req, res, next) {
  const client = getSupabase();
  if (!client) return res.status(503).json({ error: 'Site storage is unavailable.' });
  req.database = client;
  next();
}

function requireJson(req, res, next) {
  if (!req.is('application/json')) {
    return res.status(415).json({ error: 'Use Content-Type: application/json.' });
  }
  parseBody(req, res, next);
}

function databaseError(error, req, res, next) {
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Send a valid JSON object.' });
  }
  if (error.status === 413 || error.status === 415) {
    const message = error.status === 413 ? 'Request body exceeds 4 KB.' : 'Unsupported request body encoding.';
    return res.status(error.status).json({ error: message });
  }
  if (error.code === '23505') {
    return res.status(409).json({ error: 'A record with these unique fields already exists.' });
  }
  if (error.code === '23503') {
    return res.status(409).json({ error: 'A related record changed. Refresh and try again.' });
  }
  console.error('Site storage request failed.');
  return res.status(503).json({ error: 'Site storage is unavailable.' });
}

//here we go with the regex bro..
function validId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}

function databaseTimeout() {
  return AbortSignal.timeout(10000);
}

module.exports = { siteColumns, withDatabase, requireJson, databaseError, validId, databaseTimeout };
