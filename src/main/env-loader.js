const fs = require('node:fs');
const path = require('node:path');

function parseDotEnv(content) {
  const result = {};
  const lines = String(content).split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }

    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }

    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }

    result[key] = value;
  }

  return result;
}

/**
 * Carrega variaveis de um arquivo .env local em desenvolvimento sem sobrescrever
 * variaveis ja definidas no ambiente.
 */
function loadLocalEnv(appDir, env = process.env) {
  if (env.APPETITO_TOTEM_SKIP_DOTENV === '1') {
    return;
  }

  const envPath = path.join(appDir, '.env');
  if (!fs.existsSync(envPath)) {
    return;
  }

  const content = fs.readFileSync(envPath, 'utf8');
  const parsed = parseDotEnv(content);

  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] === undefined) {
      env[key] = value;
    }
  }
}

module.exports = {
  parseDotEnv,
  loadLocalEnv,
};
