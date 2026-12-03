# Data Platform (CIS 3339, Group 4)

A MEVN web app for nonprofit Community Health Workers: record clients, create events,
maintain services, register clients for events, and see attendance and clients by ZIP
code on a dashboard. One database can hold several organizations; each deployment
serves the one organization in `ORG_ID`, and no organization can see another's data.

Team: Ayub Saed, Ibraheem Siddiqui, Ouday Ismail, Saad Rahman, Mohammed Gheewala.
Built on the CIS 4339 Data Platform template (Spring 2023 and Fall 2022 student teams).

```text
frontend/   Vue 3 + Vite + Pinia + Vue Router + Tailwind SPA      -> see frontend/README.md
backend/    Node.js + Express + Mongoose REST API                 -> see backend/README.md
MongoDB     local MongoDB or MongoDB Atlas
```

## 1. Prerequisites

- **Node.js 18 or newer** (tested with Node 20 and 22) and npm
- **MongoDB**, either:
  - the team's MongoDB Atlas cluster (connection string in the `backend/.env` submitted on Canvas), or
  - a local [MongoDB Community Server](https://www.mongodb.com/try/download/community) on port 27017
    (Windows: `winget install MongoDB.Server`, then `Start-Service MongoDB`)
- Git

## 2. Run it locally

Two terminals, from the repository root:

```bash
# terminal 1: backend
cd backend
npm install
npm run db:init      # org, demo accounts, sample data, indexes. Safe to run again.
npm start            # API on http://localhost:3000  (check: http://localhost:3000/health)

# terminal 2: frontend
cd frontend
npm install
npm run dev          # http://localhost:5173
```

### Demo accounts

| Role | Username | Password | Can do |
| --- | --- | --- | --- |
| Viewer | `user` | `user` | view the dashboard, search and open clients, events, services |
| Editor | `admin` | `admin` | everything a viewer can, plus create, edit, delete and register clients for events |

## 3. Configuration (`.env` files)

Both files are committed with working values that exist only for this course project.

**`backend/.env`**

| Variable | What it does |
| --- | --- |
| `MONGO_URL` | MongoDB connection string: the course Atlas cluster, or `mongodb://127.0.0.1:27017/dataplatform` for local MongoDB |
| `PORT` | Port the API listens on (`3000`) |
| `ORG_ID` | The organization this deployment serves. `db:init` creates it. |
| `JWT_SECRET` | Secret used to sign login tokens |
| `JWT_EXPIRES_IN` | How long a login lasts (`8h`) |
| `CORS_ORIGIN` | Frontend origins allowed to call the API, comma separated: `http://localhost:5173` (dev) and `http://localhost:4173` (production build) |
| `SEED_VIEWER_USERNAME` / `SEED_VIEWER_PASSWORD` | Viewer account created by `db:init` (`user` / `user`) |
| `SEED_EDITOR_USERNAME` / `SEED_EDITOR_PASSWORD` | Editor account created by `db:init` (`admin` / `admin`) |

**`frontend/.env`**

| Variable | What it does |
| --- | --- |
| `VITE_ROOT_API` | URL of the backend API. Read at build time, so rebuild after changing it. Default `http://localhost:3000`. |

`backend/.env.example` and `frontend/.env.example` are templates with the same variables.

## 4. Database initialization (task D1)

```bash
cd backend
npm run db:init      # creates or updates; never deletes anything
npm run db:reset     # DESTRUCTIVE: deletes this org's users, clients, events, services, then seeds again
```

`db:init` checks `.env` first and stops with a clear message (exit code 1) if something
is missing or MongoDB can't be reached. It creates:

- the organization whose `_id` is `ORG_ID` ("Community Center")
- the `user` (viewer) and `admin` (editor) accounts, with bcrypt-hashed passwords
- 15 services, 18 clients and 16 events, with event registrations
- the indexes the API relies on (unique usernames per org, lookups by org)
- a second organization, "Riverside Clinic", with one client, event and service at fixed
  ids, used to demonstrate organization isolation (see `backend/README.md`)

Running it again updates in place, so there are never duplicates. It ends with a
summary of what it created and the two logins.

## 5. Build and run the production frontend (task D2)

```bash
cd frontend
npm run build        # writes the static site to frontend/dist
npm run serve        # serves dist on http://localhost:4173 (same as npm run preview)
```

The backend must be running, and `http://localhost:4173` is already in `CORS_ORIGIN`.
Refreshing a nested page such as `/clientdetails/<id>` works because `vite preview`
falls back to `index.html`.

## 6. Tests

```bash
cd frontend && npm test    # 34 Vitest unit tests, no backend needed
cd backend  && npm test    # 28 API integration tests, needs MongoDB running
```

The backend tests reset and seed their own database (`dataplatform_test`, or
`TEST_MONGO_URL`), never the real one. They cover login, a viewer getting `403` on every
route that changes data while the editor succeeds, organization isolation, the
duplicate-registration and not-registered rules, the error format and CORS.

For the system integration test demo, `backend/postman/Group4-integration-tests.postman_collection.json`
runs 32 requests (55 checks) against the running API: health, both logins, 401/403,
isolation, registration and error responses. Import it into Postman and use the
Collection Runner, or run `npx newman run postman/Group4-integration-tests.postman_collection.json`
from `backend/`.

## 7. Deployment

### What we used

- **Database:** MongoDB Atlas free (M0) cluster. A database user dedicated to this
  course project with read/write on the `dataplatform` database only. Network access
  allows `0.0.0.0/0` so graders can connect. The connection string goes in `MONGO_URL`.
- **Backend:** Node on the presenter's machine, `npm run db:init` then `npm start`.
- **Frontend:** the production build (`npm run build`), served with `npm run serve`
  on `http://localhost:4173`.

Steps from a fresh clone:

1. Put the Atlas connection string in `backend/.env` as `MONGO_URL`
   (format: `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/dataplatform?retryWrites=true&w=majority`).
2. `cd backend && npm install && npm run db:init && npm start`
3. Open `http://localhost:3000/health` and check for `"db": "connected"`.
4. `cd frontend && npm install && npm run build && npm run serve`
5. Open `http://localhost:4173`, log in as `admin` / `admin` or `user` / `user`.

### Hosting it online

The same build works on any Node host plus any static host, for example Render (API)
and Netlify (frontend):

1. **Backend (Render Web Service):** root directory `backend`, build `npm install`,
   start `npm start`. Add the `backend/.env` variables in the Render dashboard
   (Render sets `PORT` itself). Run `npm run db:init` once against the Atlas database.
2. **Frontend (Netlify):** base directory `frontend`, build `npm run build`, publish
   `frontend/dist`, environment variable `VITE_ROOT_API=https://<your-api>.onrender.com`.
3. **SPA fallback:** the router uses HTML5 history, so the static host must answer
   unknown paths with `index.html`. `frontend/public/_redirects` (`/*  /index.html  200`)
   does this on Netlify and Cloudflare Pages; other hosts need the same rewrite rule.
4. **CORS:** add the frontend's URL to `CORS_ORIGIN` on the backend, for example
   `CORS_ORIGIN=http://localhost:5173,http://localhost:4173,https://<your-site>.netlify.app`.
   A browser on any other origin is refused.
5. Check `https://<your-api>/health`, then log in on the deployed site.

## 8. What was done, by task

| Task | Where |
| --- | --- |
| F1 Composition API | every `.vue` file uses `<script setup>` |
| F2 `useApi` + one Axios interceptor | `frontend/src/composables/useApi.js`, `frontend/src/api/api.js` |
| F3 reusable `DataTable` | `frontend/src/components/DataTable.vue` (Find Client / Event / Service) |
| F4 session restore + editor route guard | `frontend/src/store/loggedInUser.js`, `frontend/src/router/index.js` |
| S1 auth, roles, org isolation | `backend/auth/auth.js`, `backend/lib/org.js`, every route |
| B1 registration rules | `backend/routes/events.js` (`/register`, `/deregister`) |
| B2 error format + `/health` | `backend/lib/errors.js`, `backend/app.js` |
| D1 database init | `backend/scripts/initDb.js` (`npm run db:init`) |
| D2 deployable build | `frontend/README.md`, section 5 and 7 above |
| Bonus tests | `frontend/tests/`, `backend/tests/`, `backend/postman/` |

## 9. Known limitations

- One organization per deployment (by design): to serve another organization, deploy
  again with a different `ORG_ID`.
- No user management screens: accounts come from `db:init`. There is no sign-up or
  password reset.
- The login token is kept in `localStorage` (so a refresh keeps you logged in). A
  logout or an expired token clears it; tokens can't be revoked early on the server.
- No rate limiting on login attempts.
- The backend tests need a running MongoDB (local or `TEST_MONGO_URL`).
- The committed secrets and the Atlas user are for grading this course project only
  and should be rotated or deleted afterwards. The Atlas network rule `0.0.0.0/0` is
  only there so graders can connect.
