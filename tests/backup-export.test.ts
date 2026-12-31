import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { encryptBackup, logicalDigest, validBackupAdminKey, MAX_BACKUP_BYTES } from '../src/lib/backupExport';

const password = 'test-password-not-a-real-user-secret';
const key = 'x'.repeat(40);
const asBuffer = (s: string) => Uint8Array.from(Buffer.from(s, 'base64')).buffer;
async function decrypt(envelope: Awaited<ReturnType<typeof encryptBackup>>, pass: string) {
  const material = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  const derived = await webcrypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: asBuffer(envelope.salt), iterations: envelope.iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  return webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: asBuffer(envelope.iv), tagLength: 128 }, derived, asBuffer(envelope.ciphertext));
}
test('export disabled without separate long admin key; rejects wrong key', () => {
  assert.equal(validBackupAdminKey(key, undefined), false);
  assert.equal(validBackupAdminKey('short', 'short'), false);
  assert.equal(validBackupAdminKey('wrong', key), false);
  assert.equal(validBackupAdminKey(key, key), true);
  assert.equal(validBackupAdminKey({}, key), false);
});
test('server encryption round-trips through browser-compatible WebCrypto; credentials absent from envelope', async () => {
  const data = { tables: { app_users: [{ password_hash: 'synthetic-hash', email: 'test@example.invalid' }] } };
  const envelope = await encryptBackup(data, password);
  const plain = await decrypt(envelope, password);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(plain)), data);
  assert.ok(!JSON.stringify(envelope).includes('synthetic-hash'));
  assert.ok(!JSON.stringify(envelope).includes('test@example.invalid'));
  await assert.rejects(() => decrypt(envelope, 'wrong-password-at-least-16'));
});
test('backup envelope detects corrupted ciphertext', async () => {
  const envelope = await encryptBackup({ data: 'sample' }, password);
  const bytes = Buffer.from(envelope.ciphertext, 'base64'); bytes[0] ^= 1;
  await assert.rejects(() => decrypt({ ...envelope, ciphertext: bytes.toString('base64') }, password));
});
test('rejects short passwords and oversized plaintext before generating a backup', async () => {
  await assert.rejects(() => encryptBackup({}, 'short'), /PASSWORD_LENGTH/);
  await assert.rejects(() => encryptBackup('x'.repeat(MAX_BACKUP_BYTES), password), /BACKUP_TOO_LARGE/);
});
test('stable-read fingerprint ignores object key order but detects row changes', () => {
  assert.equal(logicalDigest({ b: 2, a: 1 }), logicalDigest({ a: 1, b: 2 }));
  assert.notEqual(logicalDigest([{ a: 1 }]), logicalDigest([{ a: 2 }]));
});
test('route safety invariants: POST only, session + admin gate, same-origin, read-only and non-cacheable', () => {
  const source = readFileSync(new URL('../src/app/api/admin/backup/route.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('await currentUserId()'));
  assert.ok(source.includes('validBackupAdminKey(body.adminKey'));
  assert.ok(source.includes("request.headers.get('origin')"));
  assert.ok(source.includes("'Cache-Control': 'no-store, private'"));
  assert.ok(source.includes('logicalDigest(first) !== logicalDigest(second)'));
  assert.ok(!/export async function (GET|PUT|DELETE)/.test(source));
  assert.ok(!/\.(insert|upsert|update|delete|rpc)\(/.test(source));
  assert.ok(!source.includes('console.log'));
});

