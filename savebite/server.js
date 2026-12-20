// SaveBite web server: serves the website (public/) and the JSON API (/api/...).
require('dotenv').config();
const os = require('os');
const path = require('path');
const express = require('express');
const { loadConfig } = require('./lib/config');
const { openDb } = require('./lib/db');
const { makeSecurity } = require('./lib/security');
const { buildRoutes } = require('./lib/routes');

const config = loadConfig();
const db = openDb(config.dbPath);
const sec = makeSecurity({ jwtSecret: config.jwtSecret });
const { dispatch } = buildRoutes({ db, sec, config });

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(express.json({ limit: '20kb' }));

// Every /api request goes through the shared route table in lib/routes.js
app.all('/api/*', async (req, res) => {
  const out = await dispatch(req.method, req.path, {
    headers: req.headers,
    body: req.body,
    query: req.query,
    ip: req.ip,
  });
  res.status(out.status).json(out.body);
});

app.use(express.static(path.join(__dirname, 'public')));

// Errors raised by Express itself (for example a request body that is not valid JSON)
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

app.listen(config.port, '0.0.0.0', () => {
  console.log(`SaveBite is running:  http://localhost:${config.port}`);
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => n.address);
  if (lan.length) {
    console.log(`For the ESP32 on the same Wi-Fi use:  http://${lan[0]}:${config.port}/api/sensor-data`);
  }
  if (config.usingDefaultSecrets) {
    console.warn('Using the default JWT_SECRET / DEVICE_KEY. Fine for a demo, but set your own in .env (see .env.example).');
  }
});
