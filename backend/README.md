# Backend (Express REST API)

Node.js + Express 4 + Mongoose 6. Setup, deployment and the demo accounts for the
whole project are in the [root README](../README.md); this file covers the API itself.

## Commands

```bash
npm install
npm run db:init    # create/update the org, demo accounts, sample data, indexes (safe to re-run)
npm run db:reset   # delete this org's data first, then seed again (destructive, explicit flag)
npm start          # http://localhost:3000
npm run dev        # same, restarts on file changes (nodemon)
npm test           # 28 API tests against a separate test database (MongoDB must be running)
```

## Layout

```text
app.js               Express setup: CORS allow-list, JSON body, /health, routes, error handler, startup checks
auth/auth.js         requireAuth (401) and requireRole('editor') (403)
lib/org.js           withOrg(): adds the caller's organization to every query
lib/errors.js        HttpError helpers, asyncHandler, 404 handler, the one error handler
lib/validation.js    id checks, safe search regex, strips fields a client may not set
models/models.js     Mongoose schemas: org, users, clients, services, events
routes/              clients, events, services, org, users (login)
scripts/initDb.js    npm run db:init / db:reset
tests/api.test.js    node:test + supertest integration tests
postman/             Postman collection used for the system integration test demo
```

## Security rules (task S1)

- Every data route needs `Authorization: Bearer <token>` from `POST /users/login`.
  No token, a bad token or an expired token is `401`.
- Routes that change data (create, update, delete, register, deregister) also need
  the `editor` role. A viewer gets `403 { "error": "This action requires the editor role" }`.
- The organization comes from the token (`orgId`), never from the request body or
  query. Every query goes through `withOrg()`, so a record from another organization
  behaves exactly like a record that does not exist: `404`.
- Login answers wrong-username and wrong-password with the same
  `401 { "error": "Invalid username or password" }`, and takes the same time for both.
- CORS only allows the origins listed in `CORS_ORIGIN`.

`npm run db:init` also creates a second organization, "Riverside Clinic", with one
client, event and service at fixed ids. Use them to show isolation: with an
`admin` or `user` token each of these returns `404`.

| Record | Id |
| --- | --- |
| Client | `64f0000000000000000b0001` |
| Event | `64f0000000000000000b0002` |
| Service | `64f0000000000000000b0003` |

## Registration rules (task B1)

`PUT /events/register?event=<id>&client=<id>` and `PUT /events/deregister?event=<id>&client=<id>`

| Situation | Response |
| --- | --- |
| Missing or malformed id | `400 { error }` |
| Client or event not found, or in another organization | `404 { error }` |
| Client added / removed | `200` with the updated event |
| Client already registered | `200 { "message": "Already registered" }` (no duplicate) |
| Client was not registered | `200 { "message": "Not registered" }` |

Registration is a single atomic MongoDB update (`$addToSet` with an
`attendees: { $ne: client }` filter), so even simultaneous requests can't add the same
client twice.

## Errors and health (task B2)

Every error has the same shape, `{ "error": "<readable message>" }`:

| Status | When |
| --- | --- |
| 400 | validation failure (names the missing fields), malformed id, invalid JSON |
| 401 / 403 | not logged in / not allowed |
| 404 | record not found (or in another org), unknown route |
| 409 | delete blocked: client signed up for events, event has attendees, service used by events |
| 500 | anything unexpected: `"Something went wrong on the server"`, details only in the server log |

No response contains a stack trace, a raw Mongo error or request data.

`GET /health` needs no login: `200 { "status": "ok", "db": "connected" }`, or
`503 { "status": "degraded", "db": "disconnected" }` when MongoDB is unreachable.

## Endpoints

| Method | Path | Role |
| --- | --- | --- |
| GET | `/health` | public |
| POST | `/users/login` | public |
| GET | `/org` | public (organization name for the header) |
| GET | `/clients`, `/clients/id/:id`, `/clients/search`, `/clients/byzip` | viewer |
| POST / PUT / DELETE | `/clients`, `/clients/update/:id`, `/clients/:id` | editor |
| GET | `/events`, `/events/id/:id`, `/events/search`, `/events/attendance`, `/events/attendees/:id`, `/events/client/:id`, `/events/client/:id/not-registered`, `/events/service/:id` | viewer |
| POST / PUT / DELETE | `/events`, `/events/update/:id`, `/events/:id` | editor |
| PUT | `/events/register`, `/events/deregister` | editor |
| GET | `/services`, `/services/id/:id`, `/services/search` | viewer |
| POST / PUT / DELETE | `/services`, `/services/update/:id`, `/services/:id` | editor |

## Tests

`npm test` runs `tests/api.test.js` with Node's built-in test runner and supertest.
It resets and seeds its own database, `dataplatform_test` on the local MongoDB
(override with `TEST_MONGO_URL`), so it never touches the real data. It covers
login, 401/403 on every mutating route, organization isolation on reads, updates and
deletes, the B1 duplicate and not-registered rules (including 10 simultaneous
registrations), the B2 error shapes, and CORS.

The Postman collection in `postman/` covers the same flow by hand: import it, check
the `baseUrl` variable, and run it with the Collection Runner after `npm run db:init`
(or `npx newman run postman/Group4-integration-tests.postman_collection.json`).
