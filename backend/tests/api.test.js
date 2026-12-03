// Backend system integration tests (S1 security, B1 registration, B2 errors).
//
//   npm test
//
// Runs against a separate test database so it never touches your real data:
// TEST_MONGO_URL if set, otherwise mongodb://127.0.0.1:27017/dataplatform_test.
// MongoDB must be running. The test database is reset and seeded with
// scripts/initDb.js before the tests start.
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const TEST_DB = process.env.TEST_MONGO_URL || 'mongodb://127.0.0.1:27017/dataplatform_test';
process.env.NODE_ENV = 'test';
process.env.MONGO_URL = TEST_DB;
// load the rest of backend/.env (dotenv never overrides values set above)
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
process.env.CORS_ORIGIN = 'http://localhost:5173,http://localhost:4173';

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const { events, clients } = require('../models/models');

// Records that belong to the second "Riverside Clinic" organization (seeded by db:init)
const OTHER_ORG = {
  clientId: '64f0000000000000000b0001',
  eventId: '64f0000000000000000b0002',
  serviceId: '64f0000000000000000b0003'
};

let editor; // admin/admin token
let viewer; // user/user token

async function login(username, password) {
  const res = await request(app).post('/users/login').send({ username, password });
  return res;
}
const as = (token) => ({ Authorization: `Bearer ${token}` });

before(async () => {
  execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'initDb.js'), '--reset'], {
    env: { ...process.env, MONGO_URL: TEST_DB },
    stdio: 'ignore'
  });
  await mongoose.connect(TEST_DB, { serverSelectionTimeoutMS: 8000 });
  editor = (await login(process.env.SEED_EDITOR_USERNAME, process.env.SEED_EDITOR_PASSWORD)).body.token;
  viewer = (await login(process.env.SEED_VIEWER_USERNAME, process.env.SEED_VIEWER_PASSWORD)).body.token;
});

after(async () => {
  await mongoose.disconnect();
});

describe('health and login', () => {
  test('GET /health reports the database as connected', async () => {
    const res = await request(app).get('/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: 'ok', db: 'connected' });
  });

  test('both demo accounts can log in and get a token', () => {
    assert.ok(editor, 'admin/admin login failed');
    assert.ok(viewer, 'user/user login failed');
  });

  test('wrong password and unknown user give the same 401 message', async () => {
    const wrongPassword = await login(process.env.SEED_EDITOR_USERNAME, 'not-the-password');
    const unknownUser = await login('nobody-here', 'whatever');
    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownUser.status, 401);
    assert.deepEqual(wrongPassword.body, unknownUser.body);
    assert.deepEqual(wrongPassword.body, { error: 'Invalid username or password' });
  });

  test('login without a password is a 400', async () => {
    const res = await login('admin', '');
    assert.equal(res.status, 400);
    assert.ok(res.body.error);
  });
});

describe('S1 authentication and roles', () => {
  test('data routes need a token (401)', async () => {
    for (const url of ['/clients', '/events', '/services', '/clients/byzip', '/events/attendance']) {
      const res = await request(app).get(url);
      assert.equal(res.status, 401, url);
      assert.deepEqual(res.body, { error: 'Login required' });
    }
  });

  test('a bad token is rejected (401)', async () => {
    const res = await request(app).get('/clients').set(as('not.a.real.token'));
    assert.equal(res.status, 401);
  });

  test('the viewer can read data', async () => {
    const res = await request(app).get('/clients').set(as(viewer));
    assert.equal(res.status, 200);
    assert.ok(res.body.length >= 15);
  });

  test('the viewer gets 403 on all 11 routes that change data', async () => {
    const id = '64f00000000000000000ffff';
    const calls = [
      ['post', '/clients'],
      ['put', `/clients/update/${id}`],
      ['delete', `/clients/${id}`],
      ['post', '/services'],
      ['put', `/services/update/${id}`],
      ['delete', `/services/${id}`],
      ['post', '/events'],
      ['put', `/events/update/${id}`],
      ['delete', `/events/${id}`],
      ['put', `/events/register?event=${id}&client=${id}`],
      ['put', `/events/deregister?event=${id}&client=${id}`]
    ];
    for (const [method, url] of calls) {
      const res = await request(app)[method](url).set(as(viewer)).send({});
      assert.equal(res.status, 403, `${method.toUpperCase()} ${url}`);
      assert.deepEqual(res.body, { error: 'This action requires the editor role' });
    }
  });

  test('the editor can create, update and delete a client', async () => {
    const created = await request(app)
      .post('/clients')
      .set(as(editor))
      .send({
        firstName: 'Test',
        lastName: 'Client',
        phoneNumber: { primary: '7135550000' },
        address: { city: 'Houston', zip: '77004' }
      });
    assert.equal(created.status, 201);
    const id = created.body.client._id;

    const updated = await request(app).put(`/clients/update/${id}`).set(as(editor)).send({ lastName: 'Renamed' });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.client.lastName, 'Renamed');

    const deleted = await request(app).delete(`/clients/${id}`).set(as(editor));
    assert.equal(deleted.status, 200);
  });

  test('a client created through the API belongs to the caller\'s org, not one sent in the body', async () => {
    const created = await request(app)
      .post('/clients')
      .set(as(editor))
      .send({
        firstName: 'Org',
        lastName: 'Spoof',
        phoneNumber: { primary: '7135550001' },
        address: { city: 'Houston' },
        orgs: ['64e0380b3cc28d0876559999']
      });
    assert.equal(created.status, 201);
    assert.deepEqual(created.body.client.orgs.map(String), [process.env.ORG_ID]);
    await request(app).delete(`/clients/${created.body.client._id}`).set(as(editor));
  });
});

describe('S1 organization isolation', () => {
  test('records of another organization are never listed', async () => {
    for (const url of ['/clients', '/events', '/services']) {
      const res = await request(app).get(url).set(as(editor));
      const ids = res.body.map((r) => r._id);
      assert.ok(!Object.values(OTHER_ORG).some((id) => ids.includes(id)), url);
    }
  });

  test('reading another org\'s record by id is a 404', async () => {
    const reads = [
      `/clients/id/${OTHER_ORG.clientId}`,
      `/events/id/${OTHER_ORG.eventId}`,
      `/services/id/${OTHER_ORG.serviceId}`,
      `/events/attendees/${OTHER_ORG.eventId}`
    ];
    for (const url of reads) {
      const res = await request(app).get(url).set(as(editor));
      assert.equal(res.status, 404, url);
      assert.ok(res.body.error);
    }
  });

  test('changing or deleting another org\'s record is a 404 and changes nothing', async () => {
    const changes = [
      ['put', `/clients/update/${OTHER_ORG.clientId}`, { firstName: 'Hacked' }],
      ['delete', `/clients/${OTHER_ORG.clientId}`],
      ['put', `/services/update/${OTHER_ORG.serviceId}`, { name: 'Hacked' }],
      ['delete', `/services/${OTHER_ORG.serviceId}`],
      ['put', `/events/update/${OTHER_ORG.eventId}`, { name: 'Hacked' }],
      ['delete', `/events/${OTHER_ORG.eventId}`]
    ];
    for (const [method, url, body] of changes) {
      const res = await request(app)[method](url).set(as(editor)).send(body || {});
      assert.equal(res.status, 404, `${method.toUpperCase()} ${url}`);
    }
    const stillThere = await clients.findById(OTHER_ORG.clientId);
    assert.equal(stillThere.firstName === 'Hacked', false);
    assert.ok(await events.findById(OTHER_ORG.eventId));
  });
});

describe('B1 event registration', () => {
  let eventId;
  let clientId;

  before(async () => {
    const event = (await request(app).get('/events').set(as(editor))).body[0];
    eventId = event._id;
    const all = (await request(app).get('/clients').set(as(editor))).body;
    clientId = all.find((c) => !event.attendees.includes(c._id))._id;
  });

  test('registering adds the client once; a second call says Already registered', async () => {
    const first = await request(app).put(`/events/register?event=${eventId}&client=${clientId}`).set(as(editor));
    assert.equal(first.status, 200);
    assert.ok(first.body.attendees.includes(clientId));

    const second = await request(app).put(`/events/register?event=${eventId}&client=${clientId}`).set(as(editor));
    assert.equal(second.status, 200);
    assert.deepEqual(second.body, { message: 'Already registered' });

    const event = await events.findById(eventId);
    assert.equal(event.attendees.filter((a) => String(a) === clientId).length, 1);
  });

  test('registering the same client 10 times at once still stores it once', async () => {
    await request(app).put(`/events/deregister?event=${eventId}&client=${clientId}`).set(as(editor));
    await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app).put(`/events/register?event=${eventId}&client=${clientId}`).set(as(editor))
      )
    );
    const event = await events.findById(eventId);
    assert.equal(event.attendees.filter((a) => String(a) === clientId).length, 1);
  });

  test('deregistering twice: second call says Not registered', async () => {
    const first = await request(app).put(`/events/deregister?event=${eventId}&client=${clientId}`).set(as(editor));
    assert.equal(first.status, 200);
    assert.ok(!first.body.attendees.includes(clientId));
    const second = await request(app).put(`/events/deregister?event=${eventId}&client=${clientId}`).set(as(editor));
    assert.deepEqual(second.body, { message: 'Not registered' });
  });

  test('registering with another org\'s client or event is a 404', async () => {
    const otherClient = await request(app)
      .put(`/events/register?event=${eventId}&client=${OTHER_ORG.clientId}`)
      .set(as(editor));
    assert.equal(otherClient.status, 404);
    const otherEvent = await request(app)
      .put(`/events/register?event=${OTHER_ORG.eventId}&client=${clientId}`)
      .set(as(editor));
    assert.equal(otherEvent.status, 404);
  });

  test('registering with missing or malformed ids is a 400', async () => {
    const missing = await request(app).put('/events/register').set(as(editor));
    assert.equal(missing.status, 400);
    const malformed = await request(app).put('/events/register?event=abc&client=def').set(as(editor));
    assert.equal(malformed.status, 400);
  });
});

describe('B2 error responses', () => {
  test('a malformed id is a 400 { error }', async () => {
    const res = await request(app).get('/clients/id/not-an-id').set(as(editor));
    assert.equal(res.status, 400);
    assert.deepEqual(Object.keys(res.body), ['error']);
  });

  test('a missing record is a 404 { error }', async () => {
    const res = await request(app).get('/clients/id/64f00000000000000000ffff').set(as(editor));
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'Client not found' });
  });

  test('an unknown route is a 404 { error }', async () => {
    const res = await request(app).get('/does-not-exist');
    assert.equal(res.status, 404);
    assert.ok(res.body.error);
  });

  test('a validation failure is a 400 that names the missing fields', async () => {
    const res = await request(app).post('/clients').set(as(editor)).send({ firstName: 'Only' });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /lastName is required/);
  });

  test('invalid JSON is a 400 { error }', async () => {
    const res = await request(app)
      .post('/clients')
      .set(as(editor))
      .set('Content-Type', 'application/json')
      .send('{"firstName": ');
    assert.equal(res.status, 400);
    assert.deepEqual(res.body, { error: 'Request body is not valid JSON' });
  });

  test('deleting a client who is signed up for events is a 409', async () => {
    const event = (await request(app).get('/events').set(as(editor))).body.find((e) => e.attendees.length);
    const res = await request(app).delete(`/clients/${event.attendees[0]}`).set(as(editor));
    assert.equal(res.status, 409);
    assert.ok(res.body.error);
  });

  test('an unexpected server error is a 500 with a generic message', async () => {
    const express = require('express');
    const { errorHandler } = require('../lib/errors');
    const broken = express();
    broken.get('/boom', () => {
      throw new Error('secret internal detail at db.js:42');
    });
    broken.use(errorHandler);
    const res = await request(broken).get('/boom');
    assert.equal(res.status, 500);
    assert.deepEqual(res.body, { error: 'Something went wrong on the server' });
  });

  test('error responses never contain stack traces', async () => {
    const res = await request(app).get('/clients/id/not-an-id').set(as(editor));
    assert.doesNotMatch(JSON.stringify(res.body), /at .*\.js:\d+/);
  });
});

describe('CORS', () => {
  test('the frontend origin is allowed', async () => {
    const res = await request(app).get('/health').set('Origin', 'http://localhost:5173');
    assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:5173');
  });

  test('an unknown origin gets no CORS header', async () => {
    const res = await request(app).get('/health').set('Origin', 'http://evil.example');
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  });
});
