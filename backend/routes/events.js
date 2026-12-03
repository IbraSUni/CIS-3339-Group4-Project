// API endpoints for the "events" collection.
// Every route requires login; changes and registrations require the editor
// role; every query is scoped to the user's organization with withOrg()
// (task S1). Registration rules are task B1.
const express = require('express');
const { events, clients, services } = require('../models/models');
const { requireAuth, requireRole } = require('../auth/auth');
const { withOrg, orgIdOf } = require('../lib/org');
const { asyncHandler, notFound, badRequest, conflict } = require('../lib/errors');
const { contains, requireObjectId, stripProtected } = require('../lib/validation');

const router = express.Router();
const editorOnly = [requireAuth, requireRole('editor')];
const DAY = 24 * 60 * 60 * 1000;

// Keep only service ids that belong to the caller's organization.
async function ownServiceIds(ids, req) {
  if (!Array.isArray(ids) || !ids.length) return [];
  const valid = ids.filter((id) => /^[a-f0-9]{24}$/i.test(String(id)));
  return services.find(withOrg({ _id: { $in: valid } }, req)).distinct('_id');
}

// GET /events - newest first
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await events.find(withOrg({}, req)).sort({ date: -1 }));
  })
);

// GET /events/id/:id
router.get(
  '/id/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const event = await events.findOne(withOrg({ _id: requireObjectId(req.params.id) }, req));
    if (!event) throw notFound('Event not found');
    res.json(event);
  })
);

// GET /events/search?searchBy=name&name=  |  ?searchBy=date&eventDate=YYYY-MM-DD
router.get(
  '/search',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { searchBy, name = '', eventDate = '' } = req.query;
    const filter = {};
    if (searchBy === 'name') {
      if (!name.trim()) throw badRequest('Enter an event name to search for');
      filter.name = contains(name);
    } else if (searchBy === 'date') {
      const start = new Date(`${eventDate}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || Number.isNaN(start.getTime())) {
        throw badRequest('eventDate must be YYYY-MM-DD');
      }
      // the whole calendar day, not just midnight
      filter.date = { $gte: start, $lt: new Date(start.getTime() + DAY) };
    } else {
      throw badRequest('searchBy must be "name" or "date"');
    }
    res.json(await events.find(withOrg(filter, req)).sort({ date: -1 }));
  })
);

// GET /events/client/:id - events the client is registered for
router.get(
  '/client/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const clientId = requireObjectId(req.params.id, 'client id');
    res.json(await events.find(withOrg({ attendees: clientId }, req)).sort({ date: -1 }));
  })
);

// GET /events/client/:id/not-registered - events the client could still join
router.get(
  '/client/:id/not-registered',
  requireAuth,
  asyncHandler(async (req, res) => {
    const clientId = requireObjectId(req.params.id, 'client id');
    res.json(await events.find(withOrg({ attendees: { $ne: clientId } }, req)).sort({ date: -1 }));
  })
);

// GET /events/attendees/:id - client records of an event's attendees
router.get(
  '/attendees/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const event = await events.findOne(withOrg({ _id: requireObjectId(req.params.id) }, req));
    if (!event) throw notFound('Event not found');
    const attendees = await clients.find(withOrg({ _id: { $in: event.attendees } }, req, 'orgs'));
    res.json(attendees);
  })
);

// GET /events/service/:id - events that offer a service
router.get(
  '/service/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const serviceId = requireObjectId(req.params.id, 'service id');
    const list = await events
      .find(withOrg({ services: serviceId }, req))
      .select({ _id: 1, name: 1, date: 1, address: { line1: 1 } })
      .sort({ date: -1 })
      .lean();
    res.json(list);
  })
);

// POST /events (editor)
router.post(
  '/',
  ...editorOnly,
  asyncHandler(async (req, res) => {
    const body = stripProtected(req.body, ['attendees']);
    const event = await events.create({
      ...body,
      services: await ownServiceIds(body.services, req),
      attendees: [],
      org: orgIdOf(req)
    });
    res.status(201).json({ message: 'New event created successfully', event });
  })
);

// PUT /events/update/:id (editor). Attendees change only through register/deregister.
router.put(
  '/update/:id',
  ...editorOnly,
  asyncHandler(async (req, res) => {
    const update = stripProtected(req.body, ['attendees']);
    if ('services' in update) update.services = await ownServiceIds(update.services, req);
    const event = await events.findOneAndUpdate(
      withOrg({ _id: requireObjectId(req.params.id) }, req),
      { $set: update },
      { new: true, runValidators: true }
    );
    if (!event) throw notFound('Event not found');
    res.json({ message: 'Event updated successfully', event });
  })
);

// Shared checks for register/deregister (task B1, rule 1): both the client and
// the event must exist AND belong to the caller's organization, otherwise 404.
async function loadRegistrationPair(req) {
  if (!req.query.event || !req.query.client) throw badRequest('event and client query parameters are required');
  const eventId = requireObjectId(req.query.event, 'event id');
  const clientId = requireObjectId(req.query.client, 'client id');
  const [event, client] = await Promise.all([
    events.findOne(withOrg({ _id: eventId }, req)),
    clients.findOne(withOrg({ _id: clientId }, req, 'orgs'))
  ]);
  if (!event || !client) throw notFound('Client or event not found');
  return { eventId, clientId };
}

// PUT /events/register?event=<eventId>&client=<clientId> (editor)
router.put(
  '/register',
  ...editorOnly,
  asyncHandler(async (req, res) => {
    const { eventId, clientId } = await loadRegistrationPair(req);
    // Atomic: only matches when the client is not yet an attendee, so two
    // quick clicks can never create a duplicate (rule 2).
    const updated = await events.findOneAndUpdate(
      withOrg({ _id: eventId, attendees: { $ne: clientId } }, req),
      { $addToSet: { attendees: clientId } },
      { new: true }
    );
    if (!updated) return res.status(200).json({ message: 'Already registered' });
    return res.status(200).json(updated);
  })
);

// PUT /events/deregister?event=<eventId>&client=<clientId> (editor)
router.put(
  '/deregister',
  ...editorOnly,
  asyncHandler(async (req, res) => {
    const { eventId, clientId } = await loadRegistrationPair(req);
    const updated = await events.findOneAndUpdate(
      withOrg({ _id: eventId, attendees: clientId }, req),
      { $pull: { attendees: clientId } },
      { new: true }
    );
    if (!updated) return res.status(200).json({ message: 'Not registered' }); // rule 3
    return res.status(200).json(updated);
  })
);

// DELETE /events/:id (editor), only when nobody is registered
router.delete(
  '/:id',
  ...editorOnly,
  asyncHandler(async (req, res) => {
    const id = requireObjectId(req.params.id);
    const event = await events.findOne(withOrg({ _id: id }, req));
    if (!event) throw notFound('Event not found');
    if (event.attendees.length > 0) throw conflict("Event has attendees and can't be deleted.");
    await events.deleteOne(withOrg({ _id: id }, req));
    res.json({ message: 'Event deleted successfully' });
  })
);

// GET /events/attendance - events from the last two months, for the dashboard
router.get(
  '/attendance',
  requireAuth,
  asyncHandler(async (req, res) => {
    const now = new Date();
    const twoMonthsAgo = new Date(now);
    twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);
    res.json(await events.find(withOrg({ date: { $gte: twoMonthsAgo, $lte: now } }, req)).sort({ date: 1 }));
  })
);

module.exports = router;
