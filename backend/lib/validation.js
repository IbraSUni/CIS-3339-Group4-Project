// Small helpers for request input.
const mongoose = require('mongoose');
const { badRequest } = require('./errors');

// Escape user text before putting it in a regular expression, so characters
// like ( or * are searched literally instead of changing (or breaking) the
// pattern.
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Case-insensitive "contains" match for search routes.
const contains = (text) => ({ $regex: escapeRegex(text.trim()), $options: 'i' });

// Throws 400 unless value is a valid ObjectId; returns it as an ObjectId.
function requireObjectId(value, label = 'id') {
  if (!value || !mongoose.Types.ObjectId.isValid(String(value)) || String(value).length !== 24) {
    throw badRequest(`Invalid ${label}`);
  }
  return new mongoose.Types.ObjectId(String(value));
}

// Remove fields a client must never set directly (ids, organization,
// registrations), so an update can't move a record to another organization.
function stripProtected(body, extra = []) {
  const copy = { ...(body || {}) };
  for (const key of ['_id', '__v', 'org', 'orgs', ...extra]) delete copy[key];
  return copy;
}

module.exports = { escapeRegex, contains, requireObjectId, stripProtected };
