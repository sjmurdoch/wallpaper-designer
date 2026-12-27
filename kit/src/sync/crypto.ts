// Keys and encryption, with the browser's Web Crypto only.

type Bytes = Uint8Array<ArrayBuffer>;
const subtle = globalThis.crypto.subtle;
export const utf8 = (text: string): Bytes => new TextEncoder().encode(text) as Bytes;
export const random = (length: number): Bytes => crypto.getRandomValues(new Uint8Array(length));

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
export const fromBase64 = (text: string): Bytes => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
export const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

// Crockford's base 32: no I, L, O or U, so it can be read out and typed.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function toCode(bytes: Uint8Array): string {
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  return bits.match(/.{1,5}/g)!.map((five) => ALPHABET[parseInt(five.padEnd(5, '0'), 2)]).join('');
}
/** A code as someone typed it: any case or spacing, with letters that look like digits taken as those. */
const cleaned = (text: string) => text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

/** An invite's 12 characters, which the relay makes. The codes that devices make are longer. */
export function inviteFrom(text: string): string | undefined {
  const clean = cleaned(text);
  return clean.length === 12 && [...clean].every((c) => ALPHABET.includes(c)) ? clean : undefined;
}
export function fromCode(text: string, length: number): Bytes | undefined {
  const clean = cleaned(text);
  if (clean.length !== Math.ceil((length * 8) / 5)) return undefined;
  let bits = '';
  for (const c of clean) {
    const value = ALPHABET.indexOf(c);
    if (value < 0) return undefined;
    bits += value.toString(2).padStart(5, '0');
  }
  // Unused bits must be zero, or a mistyped last character would pass.
  if (bits.slice(length * 8).includes('1')) return undefined;
  return Uint8Array.from({ length }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2));
}

export const sha256 = async (bytes: Bytes): Promise<Bytes> => new Uint8Array(await subtle.digest('SHA-256', bytes));

export async function derive(secret: Bytes, label: string, length = 32): Promise<Bytes> {
  const key = await subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  const info = utf8(`web-dev sync 1 ${label}`);
  return new Uint8Array(
    await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info }, key, length * 8),
  );
}
const aes = (key: Bytes) => subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']);

export interface SpaceKeys {
  /** What they were made from. */
  secret: Bytes;
  id: string;
  /** Sent to the relay, which keeps only a hash of each. */
  readToken: string;
  writeToken: string;
  key: CryptoKey;
}
/** Everything but the write token comes from `view`, so that a view-only member could be given that alone. */
export async function spaceKeys(secret: Bytes): Promise<SpaceKeys> {
  const viewSecret = await derive(secret, 'view');
  const [id, read, write, key] = await Promise.all([
    derive(viewSecret, 'space', 16),
    derive(viewSecret, 'read'),
    derive(secret, 'write'),
    derive(viewSecret, 'key'),
  ]);
  return { secret, id: hex(id), readToken: hex(read), writeToken: hex(write), key: await aes(key) };
}

async function pipe(bytes: Bytes, through: CompressionStream | DecompressionStream): Promise<Bytes> {
  // Not a Blob: Safari reads those through another process, which can fail while a page reloads.
  const source = new ReadableStream<Bytes>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  const stream = source.pipeThrough(through as ReadableWritablePair<Bytes, Bytes>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const PAD = 512;

/** `context` is authenticated, so what is encrypted cannot be passed off as something else. */
export async function seal(key: CryptoKey, value: unknown, context: string): Promise<Bytes> {
  const body = await pipe(utf8(JSON.stringify(value)), new CompressionStream('deflate-raw'));
  const padded = new Uint8Array(Math.ceil((body.length + 4) / PAD) * PAD);
  new DataView(padded.buffer).setUint32(0, body.length);
  padded.set(body, 4);
  const iv = random(12);
  const sealed = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(context) }, key, padded);
  const out = new Uint8Array(12 + sealed.byteLength);
  out.set(iv);
  out.set(new Uint8Array(sealed), 12);
  return out;
}
/** Throws if anything was altered, or the context differs. */
export async function open<T>(key: CryptoKey, bytes: Bytes, context: string): Promise<T> {
  const algorithm = { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: utf8(context) };
  const padded = new Uint8Array(await subtle.decrypt(algorithm, key, bytes.slice(12)));
  const length = new DataView(padded.buffer).getUint32(0);
  const body = await pipe(padded.slice(4, 4 + length), new DecompressionStream('deflate-raw'));
  return JSON.parse(new TextDecoder().decode(body));
}

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
export interface DeviceKeys {
  /** Not extractable: it can be stored in IndexedDB, but not read. */
  privateKey: CryptoKey;
  publicKey: string;
}
export async function deviceKeys(): Promise<DeviceKeys> {
  const pair = await subtle.generateKey(CURVE, false, ['deriveBits']);
  return { privateKey: pair.privateKey, publicKey: toBase64(new Uint8Array(await subtle.exportKey('raw', pair.publicKey))) };
}
/** A key only these two devices can make. */
export async function sharedKey(mine: CryptoKey, theirs: string, label: string): Promise<CryptoKey> {
  const other = await subtle.importKey('raw', fromBase64(theirs), CURVE, false, []);
  const bits = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: other }, mine, 256));
  return aes(await derive(bits, label));
}

export interface JoinKeys {
  id: string;
  token: string;
  key: CryptoKey;
}
export async function joinKeys(code: Bytes): Promise<JoinKeys> {
  const [id, token, key] = await Promise.all([derive(code, 'join', 16), derive(code, 'join token'), derive(code, 'join key')]);
  return { id: hex(id), token: hex(token), key: await aes(key) };
}
/** Shown on both devices. A different device or link gives different digits. */
export async function joinDigits(code: Bytes, publicKey: string): Promise<string> {
  const bytes = await derive(code, `digits ${publicKey}`, 4);
  return String(new DataView(bytes.buffer).getUint32(0) % 10_000).padStart(4, '0');
}
