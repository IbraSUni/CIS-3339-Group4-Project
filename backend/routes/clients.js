// API endpoints for the "clients" collection.
//
// Security (task S1): every route requires a valid login; create, update and
// delete also require the editor role. Every query is scoped to the user's
// organization with withOrg(..., 'orgs') because clients store an `orgs` array.
const express = require('express');
const { clients, events } = require('../models/models');
const { requireAuth, requireRole } = require('../auth/auth');
const { withOrg, orgIdOf } = require('../lib/org');
const { asyncHandler, notFound, badRequest, conflict } = require('../lib/errors');
const { contains, requireObjectId, stripProtected } = require('../lib/validation');

const router = express.Router();
const editorOnly = [requireAuth, requireRole('editor')];
const scoped = (filter, req) => withOrg(filter, req, 'orgs');

// GET /clients - all clients of the organization
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await clients.find(scoped({}, req)).sort({ lastName: 1, firstName: 1 }));
  })
);

// GET /clients/id/:id - one client
router.get(
  '/id/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const client = await clients.findOne(scoped({ _id: requireObjectId(req.params.id) }, req));
    if (!client) throw notFound('Client not found');
    res.json(client);
  })
);

// GET /clients/search?searchBy=name&firstName=&lastName=  |  ?searchBy=number&phoneNumber=
router.get(
  '/search',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { searchBy, firstName = '', lastName = '', phoneNumber = '' } = req.query;
    const filter = {};
    if (searchBy === 'name') {
      if (!firstName.trim() && !lastName.trim()) throw badRequest('Enter a first or last name to search for');
      if (firstName.trim()) filter.firstName = contains(firstName);
      if (lastName.trim()) filter.lastName = contains(lastName);
    } else if (searchBy === 'number') {
      if (!phoneNumber.trim()) throw badRequest('Enter a phone number to search for');
      filter['phoneNumber.primary'] = contains(phoneNumber);
    } else {
      throw badRequest('searchBy must be "name" or "number"');
    }
    res.json(await clients.find(scoped(filter, req)).sort({ lastName: 1, firstName: 1 }));
  })
);

// POST /clients - create (editor)
router.post(
  '/',
  ...editorOnly,
  asyncHandler(async (req, res) => {
    const client = await clients.create({ ...stripProtected(req.body), orgs: [orgIdOf(req)] });
    res.status(201).json({ message: 'New client created successfully', client });
  })
);

// PUT /clients/update/:id - update (editor)
router.put(
  '/update/:id',
  ...editorOnly,
  asyncHandler(async (req, res) => {
    const client = await clients.findOneAndUpdate(
      scoped({ _id: requireObjectId(req.params.id) }, req),
      { $set: stripProtected(req.body) },
      { new: true, runValidators: true }
    );
    if (!client) throw notFound('Client not found');
    res.json({ message: 'Client updated successfully', client });
  })
);

// DELETE /clients/:id - delete (editor), only when not registered for any event
router.delete(
  '/:id',
  ...editorOnly,
  asyncHandler(async (req, res) => {
    const id = requireObjectId(req.params.id);
    const client = await clients.findOne(scoped({ _id: id }, req));
    if (!client) throw notFound('Client not found');
    const registrations = await events.countDocuments(withOrg({ attendees: id }, req));
    if (registrations > 0) throw conflict("Client is signed up for events and can't be deleted.");
    await clients.deleteOne(scoped({ _id: id }, req));
    res.json({ message: 'Client deleted successfully' });
  })
);

// GET /clients/byzip - client counts per ZIP code for the dashboard
router.get(
  '/byzip',
  requireAuth,
  asyncHandler(async (req, res) => {
    const data = await clients.aggregate([
      { $match: scoped({ 'address.zip': { $exists: true, $ne: '' } }, req) },
      { $group: { _id: '$address.zip', count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } }
    ]);
    res.json(data);
  })
);

module.exports = router;
