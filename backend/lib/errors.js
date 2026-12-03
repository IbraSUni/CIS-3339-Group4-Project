// Centralized error handling (task B2).
//
// Routes throw (or pass to next) an HttpError for expected problems, and the
// errorHandler below turns EVERY error into the same JSON shape:
//
//   { "error": "Human readable message" }
//
// Stack traces, Mongo error objects and secrets never reach the client; the
// full error is logged on the server only for unexpected (500) failures.
const mongoose = require('mongoose');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

const badRequest = (message) => new HttpError(400, message);
const notFound = (message = 'Not found') => new HttpError(404, message);
const conflict = (message) => new HttpError(409, message);

// Express 4 does not catch errors thrown in async handlers; this wrapper
// forwards them to the error handler.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Turn any error into { status, message } that is safe to show to a user.
function toHttpError(err) {
  if (err instanceof HttpError) return { status: err.status, message: err.message };

  // Mongoose schema validation, e.g. a client without a last name
  if (err instanceof mongoose.Error.ValidationError) {
    const messages = Object.values(err.errors).map((e) =>
      e.kind === 'required' ? `${e.path} is required` : `${e.path} is invalid`
    );
    return { status: 400, message: messages.join(', ') };
  }

  // A malformed ObjectId in the URL or query string
  if (err instanceof mongoose.Error.CastError) {
    return { status: 400, message: `Invalid ${err.path === '_id' ? 'id' : err.path}` };
  }

  // Body that is not valid JSON (thrown by express.json())
  if (err.type === 'entity.parse.failed') {
    return { status: 400, message: 'Request body is not valid JSON' };
  }

  // Unique index violation
  if (err.code === 11000) {
    return { status: 409, message: 'A record with the same value already exists' };
  }

  return { status: 500, message: 'Something went wrong on the server' };
}

// 404 for any route that does not exist
function notFoundHandler(req, res, next) {
  next(notFound(`Route not found: ${req.method} ${req.originalUrl}`));
}

// Registered after every route in app.js
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const { status, message } = toHttpError(err);
  if (status >= 500 && process.env.NODE_ENV !== 'test') {
    // Full details stay in the server log only (no request object dump).
    console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
  }
  res.status(status).json({ error: message });
}

module.exports = { HttpError, badRequest, notFound, conflict, asyncHandler, notFoundHandler, errorHandler, toHttpError };
