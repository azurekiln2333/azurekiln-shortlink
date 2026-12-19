import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const BCRYPT_ROUNDS = 10;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

/**
 * Verifies PHP password_hash() ($2y$), bcrypt ($2a$/$2b$), and legacy plaintext link passwords.
 */
export async function verifyPassword(
  plain: string,
  storedHash: string,
  allowLegacyPlaintext = false
): Promise<boolean> {
  if (!storedHash) {
    return false;
  }
  if (
    storedHash.startsWith('$2y$') ||
    storedHash.startsWith('$2a$') ||
    storedHash.startsWith('$2b$')
  ) {
    const normalized = storedHash.startsWith('$2y$')
      ? `$2b$${storedHash.slice(4)}`
      : storedHash;
    return bcrypt.compare(plain, normalized);
  }
  if (allowLegacyPlaintext) {
    const a = Buffer.from(plain, 'utf8');
    const b = Buffer.from(storedHash, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  return false;
}
