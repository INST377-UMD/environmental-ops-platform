const express = require('express');
const path = require('node:path');
const sites = require('./sites');
const { router: environment } = require('./environment');

const app = express();
const port = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ status: 'ok' });
});

app.use('/api/sites', sites);
app.use('/api', environment);

if (require.main === module) {
  const server = app.listen(port);
  server.on('listening', () => {
    console.log(`Environmental Operations and Risk Platform is listening on port ${port}`);
  });
}

module.exports = app;
