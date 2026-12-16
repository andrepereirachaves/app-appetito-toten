const crypto = require('node:crypto');

const SCRYPT_PREFIX = 'scrypt';
const SALT_BYTES = 16;
const KEY_LENGTH = 64;
const HASH_REGEX = /^scrypt\$([0-9a-f]{32,64})\$([0-9a-f]{128})$/;

/**
 * Gera um hash scrypt com salt aleatorio no formato `scrypt$<saltHex>$<hashHex>`.
 */
function hashPassword(password, saltHex) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('A senha deve ser uma string nao vazia.');
  }

  const salt = saltHex || crypto.randomBytes(SALT_BYTES).toString('hex');
  if (!/^[0-9a-f]{32,64}$/.test(salt)) {
    throw new Error('Salt invalido para hash scrypt.');
  }

  const derived = crypto.scryptSync(password, Buffer.from(salt, 'hex'), KEY_LENGTH);
  return `${SCRYPT_PREFIX}$${salt}$${derived.toString('hex')}`;
}

/**
 * Verifica se uma string segue o formato esperado de hash scrypt.
 */
function isValidPasswordHash(storedHash) {
  return typeof storedHash === 'string' && HASH_REGEX.test(storedHash.trim());
}

/**
 * Confere a senha digitada contra o hash armazenado em tempo constante.
 */
function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || password.length === 0) {
    return false;
  }

  if (typeof storedHash !== 'string') {
    return false;
  }

  const match = storedHash.trim().match(HASH_REGEX);
  if (!match) {
    return false;
  }

  const [, saltHex, expectedHex] = match;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expectedBuf.length);

  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

module.exports = {
  hashPassword,
  isValidPasswordHash,
  verifyPassword,
};
