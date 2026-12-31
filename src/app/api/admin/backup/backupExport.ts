import { createCipheriv, createHash, pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(pbkdf2);
export const BACKUP_FORMAT = 'gold-encrypted-backup';
export const BACKUP_ITERATIONS = 600000;
export const MAX_BACKUP_BYTES = 2 * 1024 * 1024;

export function validBackupAdminKey(input: unknown, expected: string | undefined): boolean {
  if (!expected || expected.length < 32 || typeof input !== 'string' || input.length > 1024) return false;
  return timingSafeEqual(createHash('sha256').update(input).digest(), createHash('sha256').update(expected).digest());
}

export function logicalDigest(value: unknown): string {
  // Canonicalize JSON object key order; array order is supplied by primary-key order.
  const canonical = (v: any): any => Array.isArray(v) ? v.map(canonical)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}

export async function encryptBackup(value: unknown, password: string) {
  if (typeof password !== 'string' || password.length < 16 || password.length > 1024) throw new Error('PASSWORD_LENGTH');
  const plain = Buffer.from(JSON.stringify(value), 'utf8');
  if (plain.length > MAX_BACKUP_BYTES) throw new Error('BACKUP_TOO_LARGE');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await derive(password, salt, BACKUP_ITERATIONS, 32, 'sha256');
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    return {
      format: BACKUP_FORMAT, version: 1,
      kdf: 'PBKDF2-SHA256', iterations: BACKUP_ITERATIONS,
      cipher: 'AES-256-GCM', salt: salt.toString('base64'), iv: iv.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
  } finally { key.fill(0); plain.fill(0); }
}
