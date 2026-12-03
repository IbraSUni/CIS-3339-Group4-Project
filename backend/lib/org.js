// Organization isolation (task S1).
//
// Every query on clients, events and services goes through withOrg(), which
// adds the logged-in user's organization to the filter. The organization id
// always comes from the verified JWT (req.user.orgId), never from the request
// body, URL or query string.
//
//   events.find(withOrg({ name: 'Fall Flu Clinic' }, req))          // events.org
//   clients.find(withOrg({ lastName: 'Lopez' }, req, 'orgs'))        // clients.orgs (array)
//
// The field name differs because the template stores clients with an `orgs`
// array and events/services with a single `org` id. MongoDB matches a single
// id against an array field, so the same helper works for both.
const mongoose = require('mongoose');

function orgIdOf(req) {
  const orgId = req.user && req.user.orgId;
  if (!orgId || !mongoose.Types.ObjectId.isValid(orgId)) {
    // requireAuth rejects tokens without an orgId, so this is a programming
    // error (withOrg used on a route without requireAuth).
    throw new Error('withOrg() needs an authenticated request with an orgId');
  }
  return new mongoose.Types.ObjectId(orgId);
}

function withOrg(filter, req, field = 'org') {
  return { ...filter, [field]: orgIdOf(req) };
}

module.exports = { withOrg, orgIdOf };
