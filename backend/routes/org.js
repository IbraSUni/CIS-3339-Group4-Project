// The organization this backend instance is configured for (ORG_ID).
// Public: the frontend shows the organization name before login.
const express = require('express');
const { orgs } = require('../models/models');
const { asyncHandler, notFound } = require('../lib/errors');

const router = express.Router();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const org = await orgs.findById(process.env.ORG_ID).lean();
    if (!org) throw notFound('Organization not found. Run npm run db:init.');
    res.json(org.name);
  })
);

module.exports = router;
