// Authentication and authorization middleware (task S1).
//
//   requireAuth            401 unless the request carries a valid JWT
//   requireRole('editor')  403 unless the logged-in user has that role
//
// Usage rule for the API:
//   read clients/events/services                 -> requireAuth
//   create/update/delete/register/deregister     -> requireAuth + requireRole('editor')
const jwt = require('jsonwebtoken');
const { HttpError } = require('../lib/errors');

function requireAuth(req, res, next) {
  const header = req.header('Authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(new HttpError(401, 'Login required'));
  }
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    // Tokens issued before organization isolation have no orgId: make the
    // user log in again instead of guessing their organization.
    if (!claims.orgId || !claims.role) {
      return next(new HttpError(401, 'Session is out of date, please log in again'));
    }
    req.user = { id: claims.sub, username: claims.username, role: claims.role, orgId: claims.orgId };
    return next();
  } catch (err) {
    const message = err.name === 'TokenExpiredError' ? 'Session expired, please log in again' : 'Invalid session token';
    return next(new HttpError(401, message));
  }
}

function requireRole(role) {
  return function roleCheck(req, res, next) {
    if (!req.user) return next(new HttpError(401, 'Login required'));
    if (req.user.role !== role) {
      return next(new HttpError(403, `This action requires the ${role} role`));
    }
    return next();
  };
}

module.exports = { requireAuth, requireRole };
