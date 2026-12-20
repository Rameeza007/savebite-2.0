// Reads settings from environment variables (see .env.example).
function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const jwtSecret = env.JWT_SECRET || 'dev-only-secret-change-me';
  const deviceKey = env.DEVICE_KEY || 'savebite-demo-device-key';

  if (production && (!env.JWT_SECRET || !env.DEVICE_KEY)) {
    throw new Error('In production you must set JWT_SECRET and DEVICE_KEY (see .env.example).');
  }

  return {
    production,
    port: Number(env.PORT) || 3000,
    dbPath: env.DB_PATH || 'data/savebite.db',
    jwtSecret,
    deviceKey,
    usingDefaultSecrets: !env.JWT_SECRET || !env.DEVICE_KEY,
  };
}

module.exports = { loadConfig };
