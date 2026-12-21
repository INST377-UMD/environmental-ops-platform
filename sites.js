const express = require('express');

const operations = require('./operations');
const {
  siteColumns, withDatabase, databaseError, validId, databaseTimeout,
} = require('./database');

const router = express.Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/', withDatabase, async (req, res) => {
  const client = req.database;

  const { data, error } = await client.from('monitored_sites')
    .select(siteColumns)
    .order('created_at', { ascending: false })
    .order('id')
    .limit(100)
    .abortSignal(databaseTimeout());

  if (error) throw error;
  return res.json({ sites: data });
});

router.use('/:siteId', (req, res, next) => {
  if (!validId(req.params.siteId)) return res.status(400).json({ error: 'Invalid site ID.' });
  next();
});

router.use('/:siteId', operations);
router.use(databaseError);

module.exports = router;
