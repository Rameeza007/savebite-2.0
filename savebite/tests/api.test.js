const test = require('node:test');
const assert = require('node:assert/strict');
const { makeEnv } = require('./helpers');

const PASSWORD = 'Password123';
const future = () => new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 16);

async function setup() {
  const env = makeEnv();
  const call = (method, path, { token, body, headers = {}, query } = {}) =>
    env.dispatch(method, path, {
      body,
      query,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    });
  const signUp = async (name, email, role) => {
    const r = await call('POST', '/api/register', { body: { name, email, password: PASSWORD, role } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body;
  };
  const donor = await signUp('Dona Donor', 'donor@example.com', 'donor');
  const receiver = await signUp('Ravi Receiver', 'receiver@example.com', 'receiver');
  const other = await signUp('Other Receiver', 'other@example.com', 'receiver');
  const listFood = async (extra = {}) => {
    const r = await call('POST', '/api/foods', {
      token: donor.token,
      body: { title: 'Veg biryani', quantity_kg: 5, location: 'MG Road, Mangaluru', pickup_time: future(), ...extra },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.food;
  };
  return { env, call, donor, receiver, other, listFood };
}

const device = { 'x-device-key': 'test-device-key' };

test('registration validates input and never stores the real password', async () => {
  const { env, call } = await setup();
  const weak = await call('POST', '/api/register', { body: { name: 'Al', email: 'a@b.co', password: 'short', role: 'donor' } });
  assert.equal(weak.status, 400);
  const badRole = await call('POST', '/api/register', { body: { name: 'Alan', email: 'alan@b.co', password: PASSWORD, role: 'admin' } });
  assert.equal(badRole.status, 400);
  const badEmail = await call('POST', '/api/register', { body: { name: 'Alan', email: 'not-an-email', password: PASSWORD, role: 'donor' } });
  assert.equal(badEmail.status, 400);
  const dup = await call('POST', '/api/register', { body: { name: 'Again', email: 'DONOR@example.com', password: PASSWORD, role: 'donor' } });
  assert.equal(dup.status, 409);
  const row = env.db.prepare('SELECT password_hash FROM users WHERE email = ?').get('donor@example.com');
  assert.ok(row.password_hash && !row.password_hash.includes(PASSWORD));
});

test('login works with the right password only', async () => {
  const { call } = await setup();
  const ok = await call('POST', '/api/login', { body: { email: 'donor@example.com', password: PASSWORD } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.role, 'donor');
  assert.ok(ok.body.token);
  const wrong = await call('POST', '/api/login', { body: { email: 'donor@example.com', password: 'wrong-password' } });
  assert.equal(wrong.status, 401);
  const nobody = await call('POST', '/api/login', { body: { email: 'nobody@example.com', password: PASSWORD } });
  assert.equal(nobody.status, 401);
  assert.equal(nobody.body.error, wrong.body.error); // same message: does not reveal which emails exist
});

test('protected routes need a valid token and the right role', async () => {
  const { call, donor, receiver } = await setup();
  assert.equal((await call('GET', '/api/foods')).status, 401);
  assert.equal((await call('GET', '/api/foods', { token: 'garbage' })).status, 401);
  const body = { title: 'Rice', quantity_kg: 2, location: 'Somewhere', pickup_time: future() };
  assert.equal((await call('POST', '/api/foods', { token: receiver.token, body })).status, 403);
  assert.equal((await call('POST', '/api/foods/1/request', { token: donor.token, body: {} })).status, 403);
});

test('donor can list food and input is validated', async () => {
  const { call, donor, listFood } = await setup();
  const food = await listFood();
  assert.equal(food.status, 'available');
  assert.equal(food.donor_name, 'Dona Donor');
  const bad = await call('POST', '/api/foods', { token: donor.token, body: { title: 'x', quantity_kg: -3, location: '', pickup_time: 'nope' } });
  assert.equal(bad.status, 400);
  const noQty = await call('POST', '/api/foods', { token: donor.token, body: { title: 'Rice', quantity_kg: 'abc', location: 'Somewhere', pickup_time: future() } });
  assert.equal(noQty.status, 400);
});

test('receivers browse available food; donors see only their own listings', async () => {
  const { call, donor, receiver, listFood } = await setup();
  await listFood({ title: 'Chapati' });
  const seen = await call('GET', '/api/foods', { token: receiver.token });
  assert.equal(seen.body.foods.length, 1);
  assert.equal(seen.body.foods[0].title, 'Chapati');
  assert.equal(seen.body.foods[0].donor_email, null); // contact not shared yet
  const mine = await call('GET', '/api/foods', { token: donor.token });
  assert.equal(mine.body.foods.length, 1);
  assert.equal(mine.body.foods[0].donor_email, 'donor@example.com');
});

test('full pickup flow: request, accept, picked up', async () => {
  const { call, donor, receiver, other, listFood } = await setup();
  const food = await listFood();

  const req = await call('POST', `/api/foods/${food.id}/request`, { token: receiver.token, body: { note: 'Can come at 6 pm' } });
  assert.equal(req.status, 200);
  assert.equal(req.body.food.status, 'requested');

  // a second receiver cannot take it, and no longer sees it
  const second = await call('POST', `/api/foods/${food.id}/request`, { token: other.token, body: {} });
  assert.equal(second.status, 409);
  assert.equal((await call('GET', '/api/foods', { token: other.token })).body.foods.length, 0);

  // donor sees who asked and the note
  const donorView = (await call('GET', '/api/foods', { token: donor.token })).body.foods[0];
  assert.equal(donorView.receiver_email, 'receiver@example.com');
  assert.equal(donorView.request_note, 'Can come at 6 pm');

  // the receiver does not get the donor's email until accepted
  assert.equal((await call('GET', '/api/foods', { token: receiver.token })).body.foods[0].donor_email, null);

  // only the owner can respond
  const wrongDonor = await call('POST', `/api/foods/${food.id}/respond`, { token: receiver.token, body: { decision: 'accept' } });
  assert.equal(wrongDonor.status, 403);

  const acc = await call('POST', `/api/foods/${food.id}/respond`, { token: donor.token, body: { decision: 'accept' } });
  assert.equal(acc.body.food.status, 'accepted');
  assert.equal((await call('GET', '/api/foods', { token: receiver.token })).body.foods[0].donor_email, 'donor@example.com');

  const picked = await call('POST', `/api/foods/${food.id}/picked-up`, { token: donor.token });
  assert.equal(picked.body.food.status, 'picked_up');
  assert.equal((await call('POST', `/api/foods/${food.id}/picked-up`, { token: donor.token })).status, 409);
});

test('declining or cancelling puts the food back on the list', async () => {
  const { call, donor, receiver, other, listFood } = await setup();
  const food = await listFood();
  await call('POST', `/api/foods/${food.id}/request`, { token: receiver.token, body: {} });
  const declined = await call('POST', `/api/foods/${food.id}/respond`, { token: donor.token, body: { decision: 'decline' } });
  assert.equal(declined.body.food.status, 'available');
  assert.equal(declined.body.food.receiver_email, null);

  await call('POST', `/api/foods/${food.id}/request`, { token: other.token, body: {} });
  assert.equal((await call('POST', `/api/foods/${food.id}/cancel`, { token: receiver.token })).status, 403); // not their request
  assert.equal((await call('POST', `/api/foods/${food.id}/cancel`, { token: other.token })).status, 200);
  const again = await call('GET', '/api/foods', { token: receiver.token });
  assert.equal(again.body.foods[0].status, 'available');
});

test('only unrequested listings can be deleted, and only by their owner', async () => {
  const { call, donor, receiver, listFood } = await setup();
  const a = await listFood();
  const b = await listFood({ title: 'Dal' });
  assert.equal((await call('DELETE', `/api/foods/${a.id}`, { token: receiver.token })).status, 403);
  await call('POST', `/api/foods/${b.id}/request`, { token: receiver.token, body: {} });
  assert.equal((await call('DELETE', `/api/foods/${b.id}`, { token: donor.token })).status, 409);
  assert.equal((await call('DELETE', `/api/foods/${a.id}`, { token: donor.token })).status, 200);
  assert.equal((await call('DELETE', `/api/foods/${a.id}`, { token: donor.token })).status, 404);
});

test('sensor endpoint needs the device key and validates readings', async () => {
  const { call, listFood } = await setup();
  const food = await listFood();
  const reading = { food_item_id: food.id, temperature: 29.5, humidity: 61, air_quality: 412, device_id: 'esp32-box-1' };

  assert.equal((await call('POST', '/api/sensor-data', { body: reading })).status, 401);
  assert.equal((await call('POST', '/api/sensor-data', { body: reading, headers: { 'x-device-key': 'wrong' } })).status, 401);

  const ok = await call('POST', '/api/sensor-data', { body: reading, headers: device });
  assert.equal(ok.status, 201);

  for (const bad of [
    { ...reading, temperature: 500 },
    { ...reading, humidity: -5 },
    { ...reading, air_quality: 'lots' },
    { ...reading, device_id: 'bad id!' },
    { ...reading, food_item_id: 'abc' },
  ]) {
    assert.equal((await call('POST', '/api/sensor-data', { body: bad, headers: device })).status, 400);
  }
  assert.equal((await call('POST', '/api/sensor-data', { body: { ...reading, food_item_id: 9999 }, headers: device })).status, 404);
});

test('readings are stored per food and shown newest first', async () => {
  const { call, receiver, listFood } = await setup();
  const food = await listFood();
  const other = await listFood({ title: 'Soup' });
  assert.equal((await call('GET', `/api/sensor-data/${food.id}/latest`, { token: receiver.token })).status, 404);

  for (const t of [25, 26, 27]) {
    await call('POST', '/api/sensor-data', { headers: device, body: { food_item_id: food.id, temperature: t, humidity: 50, air_quality: 300, device_id: 'esp32-1' } });
    await new Promise((r) => setTimeout(r, 3));
  }
  await call('POST', '/api/sensor-data', { headers: device, body: { food_item_id: other.id, temperature: 40, humidity: 50, air_quality: 300, device_id: 'esp32-2' } });

  const latest = await call('GET', `/api/sensor-data/${food.id}/latest`, { token: receiver.token });
  assert.equal(latest.body.reading.temperature, 27);
  const history = await call('GET', `/api/sensor-data/${food.id}`, { token: receiver.token });
  assert.deepEqual(history.body.readings.map((r) => r.temperature), [27, 26, 25]);
  const limited = await call('GET', `/api/sensor-data/${food.id}`, { token: receiver.token, query: { limit: '2' } });
  assert.equal(limited.body.readings.length, 2);

  assert.equal((await call('GET', `/api/sensor-data/${food.id}`)).status, 401); // must be logged in
  assert.equal((await call('GET', '/api/sensor-data/9999', { token: receiver.token })).status, 404);
});

test('deleting a listing also removes its readings', async () => {
  const { env, call, donor, listFood } = await setup();
  const food = await listFood();
  await call('POST', '/api/sensor-data', { headers: device, body: { food_item_id: food.id, temperature: 25, humidity: 50, air_quality: 300, device_id: 'esp32-1' } });
  await call('DELETE', `/api/foods/${food.id}`, { token: donor.token });
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM sensor_readings').get().n, 0);
});

test('unknown routes and wrong methods are handled', async () => {
  const { call } = await setup();
  assert.equal((await call('GET', '/api/nope')).status, 404);
  assert.equal((await call('PUT', '/api/foods')).status, 405);
  assert.equal((await call('GET', '/api/health')).status, 200);
});

test('listings accept optional expires_at and reject invalid dates', async () => {
  const { call, donor } = await setup();
  const res = await call('POST', '/api/foods', {
    token: donor.token,
    body: {
      title: 'Fresh Bread',
      quantity_kg: 4,
      location: 'Bakery',
      pickup_time: '2030-01-01T18:00',
      expires_at: '2030-01-02T12:00',
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.food.expires_at, '2030-01-02T12:00');

  const bad = await call('POST', '/api/foods', {
    token: donor.token,
    body: {
      title: 'Bad Expiry',
      quantity_kg: 2,
      location: 'Bakery',
      pickup_time: '2030-01-01T18:00',
      expires_at: 'not-a-date',
    },
  });
  assert.equal(bad.status, 400);
});

test('impact endpoint totals kg of picked_up listings only', async () => {
  const { call, donor, receiver, listFood } = await setup();
  assert.equal((await call('GET', '/api/impact')).body.total_kg, 0);

  const f1 = await listFood({ title: 'Soup', quantity_kg: 3.5 });
  await listFood({ title: 'Still Available', quantity_kg: 10 });

  await call('POST', `/api/foods/${f1.id}/request`, { token: receiver.token, body: {} });
  await call('POST', `/api/foods/${f1.id}/respond`, { token: donor.token, body: { decision: 'accept' } });
  await call('POST', `/api/foods/${f1.id}/picked-up`, { token: donor.token });

  const impact = await call('GET', '/api/impact');
  assert.equal(impact.status, 200);
  assert.equal(impact.body.total_kg, 3.5);
  assert.equal(impact.body.items_shared, 0);
});

test('flexible quantity, bulk threshold, and optional listing details work', async () => {
  const { call, donor, receiver } = await setup();
  const res = await call('POST', '/api/foods', {
    token: donor.token,
    body: {
      title: 'Community Rice',
      quantity_value: 6000,
      quantity_unit: 'g',
      bulk_transport_needed: true,
      category: 'cooked meal',
      dietary: 'vegan',
      prepared_at: '2030-01-01T10:00',
      best_before: '2030-01-01T16:00',
      storage_notes: 'Serve hot',
      allergens: ['soy', 'gluten'],
      packaging: 'covered containers',
      location: 'Main Hall',
      pickup_time: '2030-01-01T12:00',
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.food.quantity_value, 6000);
  assert.equal(res.body.food.quantity_unit, 'g');
  assert.equal(res.body.food.quantity_kg, 6);
  assert.equal(res.body.food.is_bulk, true);
  assert.equal(res.body.food.bulk_transport_needed, true);
  assert.equal(res.body.food.category, 'cooked meal');
  assert.equal(res.body.food.dietary, 'vegan');
  assert.deepEqual(res.body.food.allergens, ['soy', 'gluten']);

  const badUnit = await call('POST', '/api/foods', {
    token: donor.token,
    body: { title: 'Bad Unit', quantity_value: 2, quantity_unit: 'tons', location: 'Hall', pickup_time: '2030-01-01T12:00' },
  });
  assert.equal(badUnit.status, 400);

  const srv = await call('POST', '/api/foods', {
    token: donor.token,
    body: { title: 'Meal Boxes', quantity_value: 12, quantity_unit: 'servings', location: 'Hall', pickup_time: '2030-01-01T12:00' },
  });
  assert.equal(srv.status, 201);
  assert.equal(srv.body.food.is_bulk, false);

  for (const id of [res.body.food.id, srv.body.food.id]) {
    await call('POST', `/api/foods/${id}/request`, { token: receiver.token, body: {} });
    await call('POST', `/api/foods/${id}/respond`, { token: donor.token, body: { decision: 'accept' } });
    await call('POST', `/api/foods/${id}/picked-up`, { token: donor.token });
  }

  const impact = await call('GET', '/api/impact');
  assert.equal(impact.body.total_kg, 6);
  assert.equal(impact.body.items_shared, 12);
});

test('sensor endpoint accepts air_quality-only readings', async () => {
  const { call, donor, listFood } = await setup();
  const food = await listFood();
  const res = await call('POST', '/api/sensor-data', {
    headers: device,
    body: { food_item_id: food.id, air_quality: 412, device_id: 'esp32-mq135' },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.reading.air_quality, 412);
  assert.equal(res.body.reading.temperature, null);
  assert.equal(res.body.reading.humidity, null);

  const latest = await call('GET', `/api/sensor-data/${food.id}/latest`, { token: donor.token });
  assert.equal(latest.status, 200);
  assert.equal(latest.body.reading.air_quality, 412);
});
