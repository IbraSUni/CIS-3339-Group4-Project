// Main file for the backend REST API.
//
//   npm start        connect to MongoDB and listen on PORT
//   require('./app') get the configured Express app without starting it
//                    (used by the automated tests)
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const mongoose = require('mongoose');
const morgan = require('morgan');
const cors = require('cors');
const { notFoundHandler, errorHandler } = require('./lib/errors');

const app = express();

// ---------------------------------------------------------------------------
// CORS (task S1): only the frontend origin(s) in CORS_ORIGIN may call the API
// from a browser. Use a comma-separated list for more than one, e.g. the dev
// server and the production preview. Requests without an Origin header
// (curl, Postman, server-to-server) are not affected by CORS.
// ---------------------------------------------------------------------------
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(null, false); // no CORS headers -> the browser blocks the response
    }
  })
);

app.use(express.json());
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

// ---------------------------------------------------------------------------
// Health check (task B2): no login needed, reports whether MongoDB is connected.
// ---------------------------------------------------------------------------
app.get('/health', (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({ status: connected ? 'ok' : 'degraded', db: connected ? 'connected' : 'disconnected' });
});

// Routes
app.use('/clients', require('./routes/clients'));
app.use('/events', require('./routes/events'));
app.use('/org', require('./routes/org'));
app.use('/services', require('./routes/services'));
app.use('/users', require('./routes/users'));

// Unknown routes, then the single error handler (always { error: "..." })
app.use(notFoundHandler);
app.use(errorHandler);

// ---------------------------------------------------------------------------
// Startup (only when run with `node app.js` / `npm start`)
// ---------------------------------------------------------------------------
function checkConfig() {
  const missing = ['MONGO_URL', 'ORG_ID', 'JWT_SECRET', 'CORS_ORIGIN'].filter((key) => !process.env[key]);
  if (missing.length) {
    console.error(`Missing settings in backend/.env: ${missing.join(', ')}`);
    process.exit(1);
  }
}

async function start() {
  checkConfig();
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Server listening on port ${port}`));
  try {
    await mongoose.connect(process.env.MONGO_URL, { serverSelectionTimeoutMS: 10000 });
    console.log('Database connection Success!');
  } catch (err) {
    console.error(`Mongo Connection Error: ${err.message}`);
    console.error('Check that MongoDB is running and MONGO_URL in backend/.env is correct. GET /health shows the status.');
  }
}

if (require.main === module) start();

module.exports = app;
