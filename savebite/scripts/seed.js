// Adds demo accounts and a few food listings so you can try SaveBite straight away.
//   npm run seed
// Demo password for both accounts: Password123   (do not use this on a public website)
try { require('dotenv').config(); } catch (e) { /* dotenv is optional here */ }
const { loadConfig } = require('../lib/config');
const { openDb } = require('../lib/db');
const { makeSecurity } = require('../lib/security');

async function main() {
  const config = loadConfig();
  const db = openDb(config.dbPath);
  const sec = makeSecurity({ jwtSecret: config.jwtSecret });
  const now = new Date().toISOString();
  const password = 'Password123';

  const accounts = [
    ['Demo Donor', 'donor@savebite.demo', 'donor'],
    ['Demo Receiver', 'receiver@savebite.demo', 'receiver'],
  ];
  for (const [name, email, role] of accounts) {
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) continue;
    const hash = await sec.hashPassword(password);
    db.prepare('INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)').run(name, email, hash, role, now);
  }

  const donor = db.prepare('SELECT id FROM users WHERE email = ?').get('donor@savebite.demo');
  const existing = db.prepare('SELECT COUNT(*) AS n FROM food_items WHERE donor_id = ?').get(donor.id).n;
  if (!existing) {
    const inHours = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString().slice(0, 16);
    const foods = [
      ['Vegetable biryani', 'Freshly cooked, packed in sealed boxes.', 6, 'Hampankatta, Mangaluru', inHours(3)],
      ['Chapati and dal', 'Left over from a college event.', 4, 'Kodialbail, Mangaluru', inHours(5)],
      ['Bread and bananas', 'Unopened bread loaves and ripe bananas.', 3, 'Bejai, Mangaluru', inHours(24)],
    ];
    for (const [title, description, qty, location, when] of foods) {
      db.prepare(
        `INSERT INTO food_items (donor_id, title, description, quantity_kg, location, pickup_time, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'available', ?, ?)`
      ).run(donor.id, title, description, qty, location, when, now, now);
    }
  }

  console.log('Demo data is ready.\n  Donor:    donor@savebite.demo\n  Receiver: receiver@savebite.demo\n  Password: ' + password);
}

main().catch((err) => { console.error(err); process.exit(1); });
