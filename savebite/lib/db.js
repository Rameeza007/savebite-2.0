// Opens the SQLite database and creates the tables if they do not exist yet.
// Uses better-sqlite3 when it is installed, otherwise Node's built-in node:sqlite (Node 22.5+).
const fs = require('fs');
const path = require('path');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('donor', 'receiver')),
  created_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS food_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  donor_id     INTEGER NOT NULL REFERENCES users(id),
  title        TEXT    NOT NULL,
  description  TEXT    NOT NULL DEFAULT '',
  quantity_kg  REAL    NOT NULL CHECK (quantity_kg > 0),
  quantity_value REAL,
  quantity_unit TEXT   NOT NULL DEFAULT 'kg',
  bulk_transport_needed INTEGER NOT NULL DEFAULT 0,
  category     TEXT,
  dietary      TEXT,
  prepared_at  TEXT,
  best_before  TEXT,
  storage_notes TEXT,
  allergens    TEXT,
  packaging    TEXT,
  location     TEXT    NOT NULL,
  pickup_time  TEXT    NOT NULL,
  expires_at   TEXT,
  photo_url    TEXT,
  status       TEXT    NOT NULL DEFAULT 'available'
               CHECK (status IN ('available', 'requested', 'accepted', 'picked_up')),
  receiver_id  INTEGER REFERENCES users(id),
  request_note TEXT,
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_food_status ON food_items(status);
CREATE INDEX IF NOT EXISTS idx_food_donor ON food_items(donor_id);
CREATE INDEX IF NOT EXISTS idx_food_receiver ON food_items(receiver_id);

-- Readings sent by the ESP32 (DHT11 + MQ-135) for a specific food donation.
CREATE TABLE IF NOT EXISTS sensor_readings (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  food_item_id INTEGER NOT NULL REFERENCES food_items(id) ON DELETE CASCADE,
  temperature  REAL,
  humidity     REAL,
  air_quality  REAL    NOT NULL,
  recorded_at  TEXT    NOT NULL,
  device_id    TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sensor_food_time ON sensor_readings(food_item_id, recorded_at);
`;

function openDb(file, { driver } = {}) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });

  let db = null;
  if (driver !== 'node:sqlite') {
    try {
      const Database = require('better-sqlite3');
      db = new Database(file);
    } catch (err) {
      db = null; // not installed or could not be loaded: fall back below
    }
  }
  if (!db) {
    try {
      const { DatabaseSync } = require('node:sqlite');
      db = new DatabaseSync(file);
    } catch (err) {
      throw new Error(
        'No SQLite driver found. Run "npm install" (installs better-sqlite3) or use Node.js 22.5 or newer.'
      );
    }
  }

  db.exec('PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  const migrations = [
    'ALTER TABLE food_items ADD COLUMN expires_at TEXT;',
    'ALTER TABLE food_items ADD COLUMN photo_url TEXT;',
    'ALTER TABLE food_items ADD COLUMN quantity_value REAL;',
    "ALTER TABLE food_items ADD COLUMN quantity_unit TEXT NOT NULL DEFAULT 'kg';",
    'ALTER TABLE food_items ADD COLUMN bulk_transport_needed INTEGER NOT NULL DEFAULT 0;',
    'ALTER TABLE food_items ADD COLUMN category TEXT;',
    'ALTER TABLE food_items ADD COLUMN dietary TEXT;',
    'ALTER TABLE food_items ADD COLUMN prepared_at TEXT;',
    'ALTER TABLE food_items ADD COLUMN best_before TEXT;',
    'ALTER TABLE food_items ADD COLUMN storage_notes TEXT;',
    'ALTER TABLE food_items ADD COLUMN allergens TEXT;',
    'ALTER TABLE food_items ADD COLUMN packaging TEXT;',
  ];
  for (const sql of migrations) {
    try { db.exec(sql); } catch (_) {}
  }
  db.exec("UPDATE food_items SET quantity_value = quantity_kg, quantity_unit = 'kg' WHERE quantity_value IS NULL;");

  const sensorCols = db.prepare('PRAGMA table_info(sensor_readings)').all();
  const tempCol = sensorCols.find((c) => c.name === 'temperature');
  if (tempCol && tempCol.notnull === 1) {
    db.exec(`
      CREATE TABLE sensor_readings_new (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        food_item_id INTEGER NOT NULL REFERENCES food_items(id) ON DELETE CASCADE,
        temperature  REAL,
        humidity     REAL,
        air_quality  REAL    NOT NULL,
        recorded_at  TEXT    NOT NULL,
        device_id    TEXT    NOT NULL
      );
      INSERT INTO sensor_readings_new (id, food_item_id, temperature, humidity, air_quality, recorded_at, device_id)
      SELECT id, food_item_id, temperature, humidity, air_quality, recorded_at, device_id FROM sensor_readings;
      DROP TABLE sensor_readings;
      ALTER TABLE sensor_readings_new RENAME TO sensor_readings;
      CREATE INDEX IF NOT EXISTS idx_sensor_food_time ON sensor_readings(food_item_id, recorded_at);
    `);
  }
  return db;
}

module.exports = { openDb };
