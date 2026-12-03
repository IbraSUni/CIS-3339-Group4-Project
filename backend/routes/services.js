// API endpoints for the "services" collection.
// Every route requires login; changes require the editor role; every query is
// scoped to the user's organization with withOrg() (task S1).
const express = require('express');
const { services, events } = require('../models/models');
const { requireAuth, requireRole } = require('../auth/auth');
const { withOrg, orgIdOf } = require('../lib/org');
const { asyncHandler, notFound, badRequest, conflict } = require('../lib/errors');
const { contains, requireObjectId, stripProtected } = require('../lib/validation');

const router = express.Router();
const editorOnly = [requireAuth, requireRole('editor')];

// GET /services
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await services.find(withOrg({}, req)).sort({ name: 1 }));
  })
);

// GET /services/id/:id
router.get(
  '/id/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const service = await services.findOne(withOrg({ _id: requireObjectId(req.params.id) }, req));
    if (!service) throw notFound('Service not found');
    res.json(service);
  })
);

// GET /services/search?searchBy=name&name=  |  ?searchBy=description&description=
router.get(
  '/search',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { searchBy, name = '', description = '' } = req.query;
    const filter = {};
    if (searchBy === 'name') {
      if (!name.trim()) throw badRequest('Enter a service name to search for');
      filter.name = contains(name);
    } else if (searchBy === 'description') {
      if (!description.trim()) throw badRequest('Enter a description to search for');
      filter.description = contains(description);
    } else {
      throw badRequest('searchBy must be "name" or "description"');
    }
    res.json(await services.find(withOrg(filter, req)).sort({ name: 1 }));
  })
);

// POST /services (editor)
router.post(
  '/',
  ...editorOnly,
  asyncHandler(async (req, res) => {
    // The template assigned an array to this single-id field; it is now the
    // organization id from the token.
    const service = await services.create({ status: 'Active', ...stripProtected(req.body), org: orgIdOf(req) });
    res.status(201).json({ message: 'New service created successfully', service });
  })
);

// PUT /services/update/:id (editor)
router.put(
  '/update/:id',
  ...editorOnly,
  asyncHandler(async (req, res) => {
    const service = await services.findOneAndUpdate(
      withOrg({ _id: requireObjectId(req.params.id) }, req),
      { $set: stripProtected(req.body) },
      { new: true, runValidators: true }
    );
    if (!service) throw notFound('Service not found');
    res.json({ message: 'Service updated successfully', service });
  })
);

// DELETE /services/:id (editor), only when no event uses the service
router.delete(
  '/:id',
  ...editorOnly,
  asyncHandler(async (req, res) => {
    const id = requireObjectId(req.params.id);
    const service = await services.findOne(withOrg({ _id: id }, req));
    if (!service) throw notFound('Service not found');
    if (await events.countDocuments(withOrg({ services: id }, req))) {
      throw conflict('Service can not be deleted since it is being used by events.');
    }
    await services.deleteOne(withOrg({ _id: id }, req));
    res.json({ message: 'Service deleted successfully' });
  })
);

module.exports = router;
