import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

const ALGO = 'aes-256-gcm';
const cachedKeys = new Map<string, Buffer>();

function vaultKey(dbPath: string): Buffer {
  const envSecret = (process.env.AI_KEY_VAULT_SECRET || process.env.FLAPTAP_VAULT_SECRET || '').trim();
  const cacheId = envSecret ? 'env' : path.dirname(dbPath);
  const cached = cachedKeys.get(cacheId);
  if (cached) return cached;

  let key: Buffer;
  if (envSecret) {
    key = crypto.createHash('sha256').update(envSecret).digest();
  } else {
    const file = path.join(path.dirname(dbPath), '.vault.key');
    const saved = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
    if (/^[a-f0-9]{64}$/i.test(saved)) {
      key = Buffer.from(saved, 'hex');
    } else if (saved) {
      // Replacing a damaged file would make every saved key unreadable for good.
      throw new Error('The key vault file is damaged. Restore data/.vault.key before saving API keys.');
    } else {
      key = crypto.randomBytes(32);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, key.toString('hex'), { mode: 0o600 });
    }
  }
  cachedKeys.set(cacheId, key);
  return key;
}

export function maskSecret(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.length <= 12) return `••••${s.slice(-2)}`;
  return `${s.slice(0, 5)}••••${s.slice(-4)}`;
}

export function encryptSecret(plaintext: string, dbPath: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, vaultKey(dbPath), iv);
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}.${cipher.getAuthTag().toString('hex')}.${body.toString('hex')}`;
}

export function decryptSecret(payload: string, dbPath: string): string {
  const [iv, tag, body] = String(payload || '').split('.');
  if (!iv || !tag || !body) throw new Error('The saved API key could not be read. Enter it again.');
  try {
    const decipher = crypto.createDecipheriv(ALGO, vaultKey(dbPath), Buffer.from(iv, 'hex'));
    decipher.setAuthTag(Buffer.from(tag, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(body, 'hex')), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('The saved API key could not be read. Enter it again.');
  }
}
