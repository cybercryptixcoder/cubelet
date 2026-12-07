// Scramble keys. Every Random-state scramble is built from a short key: the key seeds the random
// position, so the same key builds the same scramble on any device, offline. Send a friend the key,
// both solve the same cube, compare times.
//
// A key is five characters. A sixth, when present, carries the scramble length (an index into the
// length stops), so a padded scramble comes out the same for both people whatever their own setting.
import { seeded } from './cube/scrambles.js';

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0/o or 1/l/i to misread

// FNV-1a, 32-bit.
function hash(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h ^ 2166136261) >>> 0;
}

export function newKey(lengthCode = '') {
  const a = new Uint32Array(5);
  crypto.getRandomValues(a);
  let key = '';
  for (const n of a) key += ALPHABET[n % ALPHABET.length];
  return key + lengthCode;
}

// The sixth character for a length stop (none for Auto, stop 0).
export const keyLengthCode = (stop) => (stop > 0 && stop < ALPHABET.length ? ALPHABET[stop] : '');

// The scramble length a key asks for: 0 (Auto) unless a sixth character names a stop.
export function keyLength(key, stops) {
  if (key.length !== 6) return 0;
  const stop = ALPHABET.indexOf(key[5]);
  return stop > 0 && stop < stops.length ? stops[stop] : 0;
}

export const normalizeKey = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 6);

export const keyRandom = (key) => seeded(hash('cubelet-key-v1:' + key));
