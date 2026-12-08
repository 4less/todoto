import { writable, get } from 'svelte/store';
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from './backend/idb';
import { api } from './api';
import { linkedFiles, vaultKey } from './stores';
import type { LinkedFile, VaultCopy } from './types';

// Encrypted copies of linked files.
//
// A linked file normally lives only on the computer it was linked on. With a
// copy kept in the storage repo it is backed up and can be restored on another
// device — but the repo only ever sees ciphertext.
//
// The key is 256 random bits, generated here and shown as 43 letters, digits,
// `-` and `_` (base64url). It is stored per device and never synced; whoever
// lacks it cannot read the copies. The file is encrypted with AES-256-GCM
// under a fresh random nonce each time, so no key derivation is involved and
// nothing about the content shows in the repo beyond its size.
//
// File layout in the repo, `vault/<uuid>.enc`:  "TDV1" · 12-byte nonce · ciphertext+tag.

const MAGIC = new TextEncoder().encode('TDV1');
const NONCE_BYTES = 12;

// ── Key ──────────────────────────────────────────────────────────────────────

const toB64 = (bytes: Uint8Array) => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const toHex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');

export function generateKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The 32 key bytes of a pasted key, or null when it isn't one. */
export function parseKey(text: string): Uint8Array | null {
  const clean = text.trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(clean)) return null;
  try {
    const bytes = fromB64(clean.replace(/-/g, '+').replace(/_/g, '/') + '=');
    return bytes.length === 32 ? bytes : null;
  } catch {
    return null;
  }
}

/** A short fingerprint that tells keys apart without revealing anything about them. */
export async function keyFingerprint(key: string): Promise<string> {
  const bytes = parseKey(key);
  if (!bytes) return '';
  return toHex(await crypto.subtle.digest('SHA-256', bytes as BufferSource)).slice(0, 8);
}

async function cryptoKey(): Promise<{ key: CryptoKey; fingerprint: string }> {
  const text = get(vaultKey);
  const bytes = parseKey(text);
  if (!bytes) throw new Error('Set the encryption key in Settings first');
  const key = await crypto.subtle.importKey('raw', bytes as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { key, fingerprint: await keyFingerprint(text) };
}

async function encrypt(plain: Uint8Array, key: CryptoKey): Promise<Uint8Array> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, plain as BufferSource));
  const out = new Uint8Array(MAGIC.length + NONCE_BYTES + cipher.length);
  out.set(MAGIC);
  out.set(nonce, MAGIC.length);
  out.set(cipher, MAGIC.length + NONCE_BYTES);
  return out;
}

async function decrypt(data: Uint8Array, key: CryptoKey): Promise<Uint8Array> {
  if (data.length < MAGIC.length + NONCE_BYTES + 16 || MAGIC.some((b, i) => data[i] !== b)) {
    throw new Error('The file in the repository is not an encrypted copy');
  }
  const nonce = data.subarray(MAGIC.length, MAGIC.length + NONCE_BYTES);
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, data.subarray(MAGIC.length + NONCE_BYTES) as BufferSource));
  } catch {
    throw new Error('Wrong key, or the encrypted copy is damaged');
  }
}

const sha256 = async (bytes: Uint8Array) => toHex(await crypto.subtle.digest('SHA-256', bytes as BufferSource));

// ── What this device knows about its local files ─────────────────────────────

// Per path: the file's hash as of a given size and modification time (so an
// unchanged file isn't re-read), and `base` — the hash of the repo copy this
// device last matched. `base` is what tells "I changed the file" apart from
// "the copy was updated elsewhere".
interface LocalRecord { size: number; mtime: number; sha: string; base?: string }
const LOCAL_KEY = 'todoto-vault-local';
function loadLocal(): Record<string, LocalRecord> {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}'); } catch { return {}; }
}
function saveLocal(all: Record<string, LocalRecord>) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(all));
}
function setLocal(path: string, rec: LocalRecord | null) {
  const all = loadLocal();
  if (rec) all[path] = rec; else delete all[path];
  saveLocal(all);
}

const readLocalFile = async (path: string) => fromB64(await invoke<string>('read_file_b64', { path }));
const fileInfo = (path: string) => invoke<[number, number] | null>('file_info', { path });

// ── Status ───────────────────────────────────────────────────────────────────

export type VaultStatus =
  | 'synced'        // local file and encrypted copy are the same
  | 'local-newer'   // the local file changed since the copy was made
  | 'repo-newer'    // the copy was updated on another device
  | 'conflict'      // both changed
  | 'missing'       // the file isn't on this computer
  | 'locked'        // no key on this device, or a different one
  | 'unavailable';  // not the desktop app

export const VAULT_LABEL: Record<VaultStatus, string> = {
  synced: 'Encrypted copy is up to date',
  'local-newer': 'Changed here since the encrypted copy was made',
  'repo-newer': 'The encrypted copy is newer than the file here',
  conflict: 'Changed both here and in the encrypted copy',
  missing: 'Not on this computer — an encrypted copy is in the repo',
  locked: 'Encrypted copy in the repo — this device does not have its key',
  unavailable: 'Encrypted copy in the repo — the desktop app is needed to use it',
};

/** Status of every linked file that has an encrypted copy, by path. */
export const vaultStatus = writable<Record<string, VaultStatus>>({});

async function statusOf(file: LinkedFile, fingerprint: string): Promise<VaultStatus> {
  const copy = file.vault!;
  if (!isTauri()) return 'unavailable';
  if (!fingerprint || fingerprint !== copy.key) return 'locked';
  const info = await fileInfo(file.id).catch(() => null);
  if (!info) return 'missing';
  const [size, mtime] = info;
  let rec = loadLocal()[file.id];
  if (!rec || rec.size !== size || rec.mtime !== mtime) {
    let sha: string;
    try { sha = await sha256(await readLocalFile(file.id)); } catch { return 'local-newer'; } // e.g. grown past the size limit
    rec = { size, mtime, sha, base: rec?.base };
    setLocal(file.id, rec);
  }
  if (rec.sha === copy.sha256) {
    if (rec.base !== copy.sha256) setLocal(file.id, { ...rec, base: copy.sha256 });
    return 'synced';
  }
  if (rec.base === copy.sha256) return 'local-newer';
  if (rec.base === rec.sha) return 'repo-newer';
  return 'conflict';
}

let refreshing: Promise<void> | null = null;
/** Re-checks every encrypted copy against the file on disk. Cheap unless a file changed. */
export function refreshVaultStatus(): Promise<void> {
  refreshing ??= (async () => {
    try {
      const fingerprint = await keyFingerprint(get(vaultKey));
      const next: Record<string, VaultStatus> = {};
      for (const f of get(linkedFiles)) {
        if (f.vault) next[f.id] = await statusOf(f, fingerprint);
      }
      vaultStatus.set(next);
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

// ── Actions ──────────────────────────────────────────────────────────────────

async function setCopy(path: string, copy: VaultCopy | undefined) {
  const now = new Date().toISOString();
  const all = get(linkedFiles);
  const existing = all.find((f) => f.id === path);
  let next: LinkedFile[];
  if (existing) {
    next = all.map((f) => {
      if (f.id !== path) return f;
      const { vault: _old, ...rest } = f;
      return copy ? { ...rest, vault: copy, updated_at: now } : { ...rest, updated_at: now };
    });
  } else if (copy) {
    next = [...all, { id: path, tags: [], vault: copy, created_at: now, updated_at: now }];
  } else {
    return;
  }
  linkedFiles.set(next);
  await api.saveLinkedFiles(next);
}

/** Encrypts the local file and stores (or replaces) its copy in the repo. */
export async function saveEncryptedCopy(path: string): Promise<void> {
  if (!isTauri()) throw new Error('Encrypted copies are made in the desktop app');
  if (/[\\/]$/.test(path)) throw new Error('Only files can be kept as an encrypted copy, not folders');
  const { key, fingerprint } = await cryptoKey();
  const existing = get(linkedFiles).find((f) => f.id === path)?.vault;
  const plain = await readLocalFile(path);
  const hash = await sha256(plain);
  const repoPath = existing?.path ?? `vault/${crypto.randomUUID()}.enc`;
  await api.putRepoFile(repoPath, await encrypt(plain, key));
  await setCopy(path, { path: repoPath, sha256: hash, size: plain.length, key: fingerprint, updated_at: new Date().toISOString() });
  const info = await fileInfo(path).catch(() => null);
  if (info) setLocal(path, { size: info[0], mtime: info[1], sha: hash, base: hash });
  await refreshVaultStatus();
}

/** Downloads and decrypts the copy and writes it over (or as) the local file. */
export async function restoreFromCopy(path: string): Promise<void> {
  if (!isTauri()) throw new Error('Encrypted copies are restored in the desktop app');
  const copy = get(linkedFiles).find((f) => f.id === path)?.vault;
  if (!copy) throw new Error('This file has no encrypted copy');
  const { key } = await cryptoKey();
  const plain = await decrypt(await api.getRepoFile(copy.path), key);
  const hash = await sha256(plain);
  // The repo file can be ahead of the synced list (or behind it) for a moment; write what the list describes or nothing.
  if (hash !== copy.sha256) throw new Error('The copy in the repository does not match its record yet. Sync, then try again');
  await invoke('write_file_b64', { path, data: toB64(plain) });
  const info = await fileInfo(path).catch(() => null);
  if (info) setLocal(path, { size: info[0], mtime: info[1], sha: hash, base: hash });
  await refreshVaultStatus();
}

/** Deletes the encrypted copy from the repo. The local file is untouched. */
export async function removeEncryptedCopy(path: string): Promise<void> {
  const copy = get(linkedFiles).find((f) => f.id === path)?.vault;
  if (!copy) return;
  await api.deleteRepoFile(copy.path);
  await setCopy(path, undefined);
  setLocal(path, null);
  await refreshVaultStatus();
}
