import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
} from './auth';

test('hashPassword and verifyPassword use salted scrypt and verify accurately', () => {
  const secret = 'SuperSecurePass#2026';
  const hashA = hashPassword(secret);
  const hashB = hashPassword(secret);

  assert.notEqual(hashA, hashB);
  assert.ok(hashA.includes(':'));
  assert.equal(verifyPassword(secret, hashA), true);
  assert.equal(verifyPassword('WrongPassword', hashA), false);
  assert.equal(verifyPassword(secret, 'malformed-hash'), false);
});

test('signSessionToken and verifySessionToken preserve admin role and reject tampered tokens', () => {
  const token = signSessionToken({
    userId: 'usr-admin-1',
    email: '9stream.online@gmail.com',
    username: 'Admin',
    role: 'admin',
  });

  const payload = verifySessionToken(token);
  assert.ok(payload);
  assert.equal(payload.userId, 'usr-admin-1');
  assert.equal(payload.email, '9stream.online@gmail.com');
  assert.equal(payload.role, 'admin');

  const [body, sig] = token.split('.');
  const tamperedToken = `${body}.x${sig.slice(1)}`;
  assert.equal(verifySessionToken(tamperedToken), null);
});
