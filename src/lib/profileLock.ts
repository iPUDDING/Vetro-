/**
 * Client-side profile PIN/password hashing using Web Crypto PBKDF2 (SHA-256).
 * Raw PINs/passwords are never stored in localStorage or exported backups.
 *
 * Security note: local profile locks prevent casual switching on shared screens;
 * they do not encrypt media or protect against someone with full OS/DevTools access.
 */

const ITERATIONS = 100_000;
const KEY_BYTES = 32;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error(
      'Este navegador no permite proteger contraseñas en este origen (se requiere HTTPS o localhost).',
    );
  }
  return subtle;
}

export function validateProfileSecret(secret: string): { ok: boolean; error?: string } {
  const trimmed = secret.trim();
  if (trimmed.length < 4) {
    return { ok: false, error: 'El PIN o contraseña debe tener al menos 4 caracteres.' };
  }
  if (trimmed.length > 64) {
    return { ok: false, error: 'El PIN o contraseña no puede superar los 64 caracteres.' };
  }
  return { ok: true };
}

export async function hashProfileSecret(secret: string): Promise<{ hash: string; salt: string }> {
  const check = validateProfileSecret(secret);
  if (!check.ok) throw new Error(check.error);

  const subtle = getSubtle();
  const saltBytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(saltBytes);

  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey('raw', encoder.encode(secret.trim()), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const derived = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    KEY_BYTES * 8,
  );

  return {
    hash: toBase64(new Uint8Array(derived)),
    salt: toBase64(saltBytes),
  };
}

export async function verifyProfileSecret(
  secret: string,
  expectedHash: string,
  salt: string,
): Promise<boolean> {
  if (!secret.trim() || !expectedHash || !salt) return false;
  const subtle = getSubtle();
  const saltBytes = fromBase64(salt);
  const expectedBytes = fromBase64(expectedHash);

  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey('raw', encoder.encode(secret.trim()), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const derived = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: new Uint8Array(saltBytes),
      iterations: ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    KEY_BYTES * 8,
  );

  return timingSafeEqual(new Uint8Array(derived), expectedBytes);
}
