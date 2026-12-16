const test = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, isValidPasswordHash, verifyPassword } = require('../src/main/auth');

test('hashPassword gera hash scrypt valido com salt unico e verifyPassword valida corretamente', () => {
  const hashA = hashPassword('minha-senha-admin');
  const hashB = hashPassword('minha-senha-admin');

  assert.notEqual(hashA, hashB);
  assert.equal(isValidPasswordHash(hashA), true);
  assert.equal(verifyPassword('minha-senha-admin', hashA), true);
  assert.equal(verifyPassword('minha-senha-admin', hashB), true);
  assert.equal(verifyPassword('senha-errada', hashA), false);
});

test('verifyPassword rejeita entradas vazias ou hashes malformados', () => {
  const validHash = hashPassword('123456');

  assert.equal(verifyPassword('', validHash), false);
  assert.equal(verifyPassword(null, validHash), false);
  assert.equal(verifyPassword('123456', ''), false);
  assert.equal(verifyPassword('123456', '123456'), false);
  assert.equal(verifyPassword('123456', 'scrypt$saltcurto$abc'), false);
  assert.equal(isValidPasswordHash('scrypt$abc$def'), false);
});
