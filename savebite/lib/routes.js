// All API routes in one place, independent of the web framework.
// server.js plugs this into Express; the tests call it directly.
const crypto = require('crypto');
const { HttpError } = require('./errors');
const v = require('./validate');

const nowIso = () => new Date().toISOString();

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Allows `max` attempts per `windowMs` for each key (used for login and sign-up).
function makeLimiter(max, windowMs) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      throw new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.');
    }
    recent.push(now);
    hits.set(key, recent);
  };
}

const FOOD_SELECT = `
  SELECT f.id, f.donor_id, f.title, f.description, f.quantity_kg, f.quantity_value, f.quantity_unit,
         f.bulk_transport_needed, f.category, f.dietary, f.prepared_at, f.best_before,
         f.storage_notes, f.allergens, f.packaging,
         f.location, f.pickup_time, f.expires_at, f.photo_url, f.status, f.receiver_id, f.request_note,
         f.created_at, f.updated_at,
         d.name AS donor_name, d.email AS donor_email,
         r.name AS receiver_name, r.email AS receiver_email
  FROM food_items f
  JOIN users d ON d.id = f.donor_id
  LEFT JOIN users r ON r.id = f.receiver_id`;

// Decides what each person is allowed to see about a listing.
function shapeFood(row, viewer) {
  const isDonor = viewer.id === row.donor_id;
  const isReceiver = row.receiver_id != null && viewer.id === row.receiver_id;
  const involved = isDonor || isReceiver;
  const pickupAgreed = row.status === 'accepted' || row.status === 'picked_up';
  const qVal = row.quantity_value != null ? Number(row.quantity_value) : Number(row.quantity_kg);
  const qUnit = row.quantity_unit || 'kg';
  return {
    id: Number(row.id),
    title: row.title,
    description: row.description,
    quantity_kg: row.quantity_kg,
    quantity_value: qVal,
    quantity_unit: qUnit,
    is_bulk: v.isBulkQuantity(qVal, qUnit),
    bulk_transport_needed: Boolean(row.bulk_transport_needed),
    category: row.category || null,
    dietary: row.dietary || null,
    prepared_at: row.prepared_at || null,
    best_before: row.best_before || null,
    storage_notes: row.storage_notes || null,
    allergens: row.allergens ? row.allergens.split(',').filter(Boolean) : [],
    packaging: row.packaging || null,
    location: row.location,
    pickup_time: row.pickup_time,
    expires_at: row.expires_at || null,
    photo_url: row.photo_url || null,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    donor_name: row.donor_name,
    // The donor's email is shared with the receiver only after the donor accepts the request.
    donor_email: isDonor || (isReceiver && pickupAgreed) ? row.donor_email : null,
    receiver_name: involved ? row.receiver_name : null,
    receiver_email: involved ? row.receiver_email : null,
    request_note: involved ? row.request_note : null,
    is_mine: involved,
  };
}

function buildRoutes({ db, sec, config, limits = {} }) {
  const authLimiter = makeLimiter(limits.authMax || 40, 15 * 60 * 1000);
  let dummyHash = null; // used so a wrong email takes as long as a wrong password

  // ---------- who is calling? ----------
  async function authorize(mode, headers) {
    if (mode === 'none') return null;

    if (mode === 'device') {
      const key = headers['x-device-key'];
      if (!key || !safeEqual(key, config.deviceKey)) {
        throw new HttpError(401, 'Invalid or missing device key.');
      }
      return null;
    }

    const match = /^Bearer (.+)$/.exec(headers['authorization'] || '');
    if (!match) throw new HttpError(401, 'Please log in first.');
    const payload = sec.verifyToken(match[1]);
    if (!payload) throw new HttpError(401, 'Your session has expired. Please log in again.');
    const row = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(payload.id);
    if (!row) throw new HttpError(401, 'Your session has expired. Please log in again.');
    if (mode === 'donor' && row.role !== 'donor') throw new HttpError(403, 'Only donors can do this.');
    if (mode === 'receiver' && row.role !== 'receiver') throw new HttpError(403, 'Only receivers can do this.');
    return { id: Number(row.id), name: row.name, email: row.email, role: row.role };
  }

  function getFoodRow(id) {
    const row = db.prepare(`${FOOD_SELECT} WHERE f.id = ?`).get(id);
    if (!row) throw new HttpError(404, 'Food listing not found.');
    return row;
  }

  function ownListing(id, user) {
    const row = getFoodRow(id);
    if (row.donor_id !== user.id) throw new HttpError(403, 'This is not your listing.');
    return row;
  }

  // ---------- accounts ----------
  async function register({ body, ip }) {
    authLimiter(ip || 'unknown');
    const name = v.str(body.name, 'Full name', { min: 2, max: 80 });
    const email = v.email(body.email);
    const password = v.password(body.password);
    const role = v.role(body.role);

    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
      throw new HttpError(409, 'An account with this email already exists. Try logging in.');
    }
    const hash = await sec.hashPassword(password);
    let info;
    try {
      info = db
        .prepare('INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(name, email, hash, role, nowIso());
    } catch (err) {
      if (/UNIQUE/i.test(String(err.message))) {
        throw new HttpError(409, 'An account with this email already exists. Try logging in.');
      }
      throw err;
    }
    const user = { id: Number(info.lastInsertRowid), name, email, role };
    return { status: 201, body: { token: sec.signToken(user), user } };
  }

  async function login({ body, ip }) {
    authLimiter(ip || 'unknown');
    const email = v.email(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    const row = db.prepare('SELECT id, name, email, role, password_hash FROM users WHERE email = ?').get(email);
    if (!dummyHash) dummyHash = await sec.hashPassword('not-a-real-password');
    const ok = await sec.verifyPassword(password, row ? row.password_hash : dummyHash);
    if (!row || !ok) throw new HttpError(401, 'Invalid email or password.');
    const user = { id: Number(row.id), name: row.name, email: row.email, role: row.role };
    return { body: { token: sec.signToken(user), user } };
  }

  // ---------- food listings ----------
  function listFoods({ user }) {
    const rows =
      user.role === 'donor'
        ? db.prepare(`${FOOD_SELECT} WHERE f.donor_id = ? ORDER BY f.created_at DESC, f.id DESC`).all(user.id)
        : db
            .prepare(
              `${FOOD_SELECT} WHERE f.status = 'available' OR f.receiver_id = ? ORDER BY f.created_at DESC, f.id DESC`
            )
            .all(user.id);
    return { body: { foods: rows.map((r) => shapeFood(r, user)) } };
  }

  function createFood({ user, body }) {
    const title = v.str(body.title, 'Food name', { min: 2, max: 100 });
    const description = v.str(body.description, 'Description', { max: 500, optional: true });
    const hasFlex = body.quantity_value !== undefined && body.quantity_value !== null && String(body.quantity_value).trim() !== '';
    const quantityValue = hasFlex
      ? v.num(body.quantity_value, 'Quantity', { min: 0.1, max: 100000 })
      : v.num(body.quantity_kg, 'Quantity (kg)', { min: 0.1, max: 10000 });
    const quantityUnit = hasFlex
      ? (v.enumOpt(body.quantity_unit || 'kg', 'Unit', v.QUANTITY_UNITS) || 'kg')
      : 'kg';
    const kgEq = v.toKgEquivalent(quantityValue, quantityUnit);
    const quantityKg = kgEq !== null ? kgEq : quantityValue;
    const bulkTransportNeeded = v.isBulkQuantity(quantityValue, quantityUnit) && Boolean(body.bulk_transport_needed) ? 1 : 0;
    const category = v.enumOpt(body.category, 'Category', v.CATEGORIES);
    const dietary = v.enumOpt(body.dietary, 'Dietary type', v.DIETARY_TYPES);
    const preparedAt = v.dateTime(body.prepared_at, 'Prepared time', { optional: true });
    const bestBefore = v.dateTime(body.best_before, 'Best before', { optional: true });
    const storageNotes = v.str(body.storage_notes, 'Storage notes', { max: 200, optional: true }) || null;
    const allergens = v.allergensList(body.allergens).join(',');
    const packaging = v.enumOpt(body.packaging, 'Packaging', v.PACKAGING_TYPES);
    const location = v.str(body.location, 'Pickup location', { min: 3, max: 150 });
    const pickupTime = v.dateTime(body.pickup_time, 'Pickup time');
    const expiresAt = v.dateTime(body.expires_at, 'Expires at', { optional: true });
    const photoUrl = v.str(body.photo_url, 'Photo URL', { max: 500, optional: true }) || null;
    const now = nowIso();
    const info = db
      .prepare(
        `INSERT INTO food_items (
           donor_id, title, description, quantity_kg, quantity_value, quantity_unit,
           bulk_transport_needed, category, dietary, prepared_at, best_before,
           storage_notes, allergens, packaging, location, pickup_time, expires_at,
           photo_url, status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available', ?, ?)`
      )
      .run(
        user.id, title, description, quantityKg, quantityValue, quantityUnit,
        bulkTransportNeeded, category, dietary, preparedAt, bestBefore,
        storageNotes, allergens, packaging, location, pickupTime, expiresAt,
        photoUrl, now, now
      );
    return { status: 201, body: { food: shapeFood(getFoodRow(Number(info.lastInsertRowid)), user) } };
  }

  function requestFood({ user, params, body }) {
    const id = v.id(params.id);
    const note = v.str(body.note, 'Note', { max: 300, optional: true });
    const info = db
      .prepare(
        `UPDATE food_items SET status = 'requested', receiver_id = ?, request_note = ?, updated_at = ?
         WHERE id = ? AND status = 'available'`
      )
      .run(user.id, note || null, nowIso(), id);
    if (info.changes === 0) {
      getFoodRow(id); // throws 404 if the listing does not exist
      throw new HttpError(409, 'This food is no longer available.');
    }
    return { body: { food: shapeFood(getFoodRow(id), user) } };
  }

  function respondToRequest({ user, params, body }) {
    const id = v.id(params.id);
    const row = ownListing(id, user);
    const decision = body.decision;
    if (decision !== 'accept' && decision !== 'decline') {
      throw new HttpError(400, 'Decision must be "accept" or "decline".');
    }
    if (row.status !== 'requested') throw new HttpError(409, 'There is no pending request for this listing.');
    if (decision === 'accept') {
      db.prepare(`UPDATE food_items SET status = 'accepted', updated_at = ? WHERE id = ? AND status = 'requested'`).run(
        nowIso(),
        id
      );
    } else {
      db.prepare(
        `UPDATE food_items SET status = 'available', receiver_id = NULL, request_note = NULL, updated_at = ?
         WHERE id = ? AND status = 'requested'`
      ).run(nowIso(), id);
    }
    return { body: { food: shapeFood(getFoodRow(id), user) } };
  }

  function markPickedUp({ user, params }) {
    const id = v.id(params.id);
    const row = ownListing(id, user);
    if (row.status !== 'accepted') throw new HttpError(409, 'Only an accepted request can be marked as picked up.');
    db.prepare(`UPDATE food_items SET status = 'picked_up', updated_at = ? WHERE id = ? AND status = 'accepted'`).run(
      nowIso(),
      id
    );
    return { body: { food: shapeFood(getFoodRow(id), user) } };
  }

  function cancelRequest({ user, params }) {
    const id = v.id(params.id);
    const row = getFoodRow(id);
    if (row.receiver_id !== user.id) throw new HttpError(403, 'This is not your request.');
    if (row.status !== 'requested' && row.status !== 'accepted') {
      throw new HttpError(409, 'This request can no longer be cancelled.');
    }
    db.prepare(
      `UPDATE food_items SET status = 'available', receiver_id = NULL, request_note = NULL, updated_at = ?
       WHERE id = ? AND receiver_id = ? AND status IN ('requested', 'accepted')`
    ).run(nowIso(), id, user.id);
    return { body: { ok: true } };
  }

  function deleteFood({ user, params }) {
    const id = v.id(params.id);
    const row = ownListing(id, user);
    if (row.status !== 'available') {
      throw new HttpError(409, 'Only listings that nobody has requested can be removed.');
    }
    db.prepare(`DELETE FROM food_items WHERE id = ? AND status = 'available'`).run(id);
    return { body: { ok: true } };
  }

  // ---------- IoT sensor data ----------
  function addSensorReading({ body }) {
    const r = v.sensorReading(body);
    getFoodRow(r.food_item_id); // 404 if the food does not exist
    const recordedAt = nowIso();
    const info = db
      .prepare(
        `INSERT INTO sensor_readings (food_item_id, temperature, humidity, air_quality, recorded_at, device_id)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(r.food_item_id, r.temperature, r.humidity, r.air_quality, recordedAt, r.device_id);
    return { status: 201, body: { reading: { id: Number(info.lastInsertRowid), ...r, recorded_at: recordedAt } } };
  }

  function listSensorReadings({ params, query }) {
    const foodId = v.id(params.foodId, 'foodId');
    getFoodRow(foodId);
    let limit = 50;
    if (query && query.limit !== undefined) limit = Math.min(Math.max(v.id(query.limit, 'limit'), 1), 200);
    const rows = db
      .prepare(
        `SELECT id, food_item_id, temperature, humidity, air_quality, recorded_at, device_id
         FROM sensor_readings WHERE food_item_id = ? ORDER BY recorded_at DESC, id DESC LIMIT ?`
      )
      .all(foodId, limit);
    return { body: { readings: rows.map((r) => ({ ...r })) } };
  }

  function latestSensorReading({ params }) {
    const foodId = v.id(params.foodId, 'foodId');
    getFoodRow(foodId);
    const row = db
      .prepare(
        `SELECT id, food_item_id, temperature, humidity, air_quality, recorded_at, device_id
         FROM sensor_readings WHERE food_item_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 1`
      )
      .get(foodId);
    if (!row) throw new HttpError(404, 'No sensor readings yet for this food.');
    return { body: { reading: { ...row } } };
  }

  // ---------- route table ----------
  const routes = [
    { method: 'GET', path: '/api/health', auth: 'none', handler: () => ({ body: { ok: true } }) },
    {
      method: 'GET',
      path: '/api/impact',
      auth: 'none',
      handler: () => {
        const rows = db
          .prepare("SELECT quantity_kg, quantity_value, quantity_unit FROM food_items WHERE status = 'picked_up'")
          .all();
        let totalKg = 0;
        let itemsShared = 0;
        for (const r of rows) {
          const val = r.quantity_value != null ? Number(r.quantity_value) : Number(r.quantity_kg);
          const unit = r.quantity_unit || 'kg';
          const kg = v.toKgEquivalent(val, unit);
          if (kg !== null) totalKg += kg;
          else itemsShared += val;
        }
        return { body: { total_kg: Math.round(totalKg * 100) / 100, items_shared: Math.round(itemsShared * 100) / 100 } };
      },
    },
    { method: 'POST', path: '/api/register', auth: 'none', handler: register },
    { method: 'POST', path: '/api/login', auth: 'none', handler: login },
    { method: 'GET', path: '/api/me', auth: 'user', handler: ({ user }) => ({ body: { user } }) },
    { method: 'GET', path: '/api/foods', auth: 'user', handler: listFoods },
    { method: 'POST', path: '/api/foods', auth: 'donor', handler: createFood },
    { method: 'POST', path: '/api/foods/:id/request', auth: 'receiver', handler: requestFood },
    { method: 'POST', path: '/api/foods/:id/respond', auth: 'donor', handler: respondToRequest },
    { method: 'POST', path: '/api/foods/:id/picked-up', auth: 'donor', handler: markPickedUp },
    { method: 'POST', path: '/api/foods/:id/cancel', auth: 'receiver', handler: cancelRequest },
    { method: 'DELETE', path: '/api/foods/:id', auth: 'donor', handler: deleteFood },
    { method: 'POST', path: '/api/sensor-data', auth: 'device', handler: addSensorReading },
    { method: 'GET', path: '/api/sensor-data/:foodId', auth: 'user', handler: listSensorReadings },
    { method: 'GET', path: '/api/sensor-data/:foodId/latest', auth: 'user', handler: latestSensorReading },
  ];

  const compiled = routes.map((r) => {
    const names = [];
    const pattern = r.path.replace(/:([A-Za-z]+)/g, (_, n) => {
      names.push(n);
      return '([^/]+)';
    });
    return { ...r, regex: new RegExp(`^${pattern}/?$`), names };
  });

  // Finds the matching route, checks who is calling, runs it and always returns { status, body }.
  async function dispatch(method, urlPath, { headers = {}, body = {}, query = {}, ip = '' } = {}) {
    try {
      let pathMatched = false;
      for (const r of compiled) {
        const m = r.regex.exec(urlPath);
        if (!m) continue;
        pathMatched = true;
        if (r.method !== method.toUpperCase()) continue;
        const params = {};
        r.names.forEach((n, i) => {
          params[n] = decodeURIComponent(m[i + 1]);
        });
        const user = await authorize(r.auth, headers);
        const out = await r.handler({ user, body: body || {}, params, query, ip, headers });
        return { status: out.status || 200, body: out.body === undefined ? {} : out.body };
      }
      return pathMatched
        ? { status: 405, body: { error: 'Method not allowed.' } }
        : { status: 404, body: { error: 'Not found.' } };
    } catch (err) {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      console.error(err);
      return { status: 500, body: { error: 'Something went wrong on the server.' } };
    }
  }

  return { routes, authorize, dispatch };
}

module.exports = { buildRoutes };
