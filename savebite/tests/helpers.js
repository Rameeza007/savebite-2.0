// Test helpers: an in-memory database and a stand-in for bcrypt/JWT that needs no npm packages.
// (The real server uses bcryptjs + jsonwebtoken, see lib/security.js.)
const crypto = require('crypto');
const { openDb } = require('../lib/db');
const { buildRoutes } = require('../lib/routes');

function fakeSecurity(secret = 'test-secret') {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const sign = (s) => crypto.createHmac('sha256', secret).update(s).digest('base64url');
  return {
    async hashPassword(pw) {
      const salt = crypto.randomBytes(8).toString('hex');
      return `fake$${salt}$${crypto.scryptSync(pw, salt, 16).toString('hex')}`;
    },
    async verifyPassword(pw, hash) {
      const [, salt, h] = hash.split('$');
      return crypto.scryptSync(pw, salt, 16).toString('hex') === h;
    },
    signToken: (u) => {
      const body = b64({ sub: u.id, role: u.role });
      return `${body}.${sign(body)}`;
    },
    verifyToken: (t) => {
      const [body, sig] = String(t).split('.');
      if (!body || sig !== sign(body)) return null;
      const p = JSON.parse(Buffer.from(body, 'base64url').toString());
      return { id: Number(p.sub), role: p.role };
    },
  };
}

function makeEnv(overrides = {}) {
  const db = openDb(':memory:');
  const config = { deviceKey: 'test-device-key', jwtSecret: 'test-secret', ...overrides };
  const api = buildRoutes({ db, sec: fakeSecurity(), config });
  return { db, config, ...api };
}

module.exports = { makeEnv, fakeSecurity };
