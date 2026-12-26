// Keep a salted PBKDF2 verifier only. It is never included in view(), room links or logs.
const textEncoder = new TextEncoder();
const challenge = textEncoder.encode('jinchun/room-entry/v1');
async function roomKey(password, salt) {
  const key = await crypto.subtle.importKey('raw', textEncoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, hash: 'SHA-256', iterations: 600000 },
    key,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify'],
  );
}
export async function protectRoom(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await roomKey(password, salt);
  const proof = await crypto.subtle.sign('HMAC', key, challenge);
  return { salt: [...salt], proof: [...new Uint8Array(proof)] };
}
export async function acceptsKey(lock, password) {
  if (!lock) return true;
  if (!password) return false;
  const key = await roomKey(password, Uint8Array.from(lock.salt));
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(lock.proof), challenge);
}
