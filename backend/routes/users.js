// Login endpoint for the "users" collection.
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { users } = require('../models/models');
const { asyncHandler, HttpError, badRequest } = require('../lib/errors');

const router = express.Router();

// One message for every failed login, so the response never reveals whether
// the username exists (task S1).
const LOGIN_FAILED = 'Invalid username or password';

// Compared against when the username does not exist, so a wrong username and
// a wrong password take about the same time to answer.
const DUMMY_HASH = '$2b$10$qu.bKyazPP/oZj0Inviy1uHrv7oG3B2JzLXvs9rfFQaQ6nYumg/4C';

// POST /users/login  { username, password } -> { token }
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      throw badRequest('Username and password are required');
    }

    // Each deployment serves one organization (ORG_ID); a user from another
    // organization cannot log in to this instance.
    const user = await users.findOne({ username, org: process.env.ORG_ID });
    const passwordMatches = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);
    if (!user || !passwordMatches) {
      throw new HttpError(401, LOGIN_FAILED);
    }

    // The token carries the organization so every later query can be scoped
    // to it (withOrg). The frontend decodes username/role/exp for the UI; the
    // server verifies the signature on every request.
    const token = jwt.sign(
      { sub: String(user._id), username: user.username, role: user.role, orgId: String(user.org) },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
    );
    res.json({ token });
  })
);

module.exports = router;
