import crypto from 'node:crypto';
import { InfrastructureError } from '@/lib/errors';

const ENVELOPE_MAGIC = Buffer.from('ECFD1', 'ascii');
const IV_BYTE_LENGTH = 12;
const AUTH_TAG_BYTE_LENGTH = 16;
const AES_KEY_BYTE_LENGTH = 32;
const KEY_VERSION_PATTERN = /^[a-zA-Z0-9._-]+$/;

/** Metadata key stored on S3/R2 objects to identify which keyring entry encrypted the payload. */
export const FISCAL_KEY_VERSION_METADATA = 'key-version';

export interface FiscalKeyring {
  readonly activeVersion: string;
  readonly keysByVersion: ReadonlyMap<string, Buffer>;
}

export interface EncryptedFiscalDocument {
  readonly body: Buffer;
  readonly keyVersion: string;
  readonly iv: Buffer;
}

/**
 * Parses `FISCAL_DOCS_ENCRYPTION_KEYS` (`v1:<base64>,v2:<base64>,...`).
 * The last entry is the active (newest) encryption key; all listed versions
 * remain available for decryption during and after key rotation.
 */
export function parseFiscalEncryptionKeys(raw: string): FiscalKeyring {
  const entries = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (entries.length === 0) {
    throw new InfrastructureError('FISCAL_DOCS_ENCRYPTION_KEYS não configurada.', {
      code: 'FISCAL_KEY_CONFIG_ERROR',
    });
  }

  const keysByVersion = new Map<string, Buffer>();
  let activeVersion = '';

  for (const entry of entries) {
    const colonIndex = entry.indexOf(':');
    if (colonIndex <= 0) {
      throw new InfrastructureError('Entrada de chave fiscal inválida: formato esperado <versao>:<base64>.', {
        code: 'FISCAL_KEY_CONFIG_ERROR',
      });
    }

    const version = entry.slice(0, colonIndex).trim();
    const encoded = entry.slice(colonIndex + 1).trim();

    if (!KEY_VERSION_PATTERN.test(version) || !encoded) {
      throw new InfrastructureError(`Versão de chave fiscal inválida: "${version}".`, {
        code: 'FISCAL_KEY_CONFIG_ERROR',
      });
    }

    if (keysByVersion.has(version)) {
      throw new InfrastructureError(`Versão de chave fiscal duplicada: "${version}".`, {
        code: 'FISCAL_KEY_CONFIG_ERROR',
      });
    }

    const keyBuffer = Buffer.from(encoded, 'base64');
    if (keyBuffer.byteLength !== AES_KEY_BYTE_LENGTH) {
      throw new InfrastructureError(
        `Chave fiscal "${version}" deve ter ${AES_KEY_BYTE_LENGTH} bytes em base64 (recebido ${keyBuffer.byteLength}).`,
        { code: 'FISCAL_KEY_CONFIG_ERROR' },
      );
    }

    keysByVersion.set(version, keyBuffer);
    activeVersion = version;
  }

  return { activeVersion, keysByVersion };
}

/**
 * Encrypts a fiscal document buffer using AES-256-GCM under the newest key in
 * `rawKeys`, generating a fresh 12-byte random IV per call and binding
 * `keyVersion` as authenticated additional data (AAD).
 */
export function encryptFiscalDoc(plaintext: Buffer, rawKeys: string): EncryptedFiscalDocument {
  const { activeVersion, keysByVersion } = parseFiscalEncryptionKeys(rawKeys);
  const key = keysByVersion.get(activeVersion);
  if (!key) {
    throw new InfrastructureError(`Chave fiscal ativa "${activeVersion}" não encontrada.`, {
      code: 'FISCAL_KEY_NOT_FOUND',
    });
  }

  const iv = crypto.randomBytes(IV_BYTE_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(activeVersion, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const body = Buffer.concat([ENVELOPE_MAGIC, iv, authTag, ciphertext]);

  return { body, keyVersion: activeVersion, iv };
}

/**
 * Decrypts a fiscal document envelope produced by `encryptFiscalDoc` using the
 * matching `keyVersion` from `rawKeys`. Fails closed with `InfrastructureError`
 * on unknown key version, malformed envelope, or GCM authentication failure.
 */
export function decryptFiscalDoc(payload: Buffer, keyVersion: string, rawKeys: string): Buffer {
  const normalizedVersion = keyVersion.trim();
  if (!normalizedVersion) {
    throw new InfrastructureError('Versão da chave ausente nos metadados do documento fiscal.', {
      code: 'FISCAL_KEY_NOT_FOUND',
    });
  }

  const { keysByVersion } = parseFiscalEncryptionKeys(rawKeys);
  const key = keysByVersion.get(normalizedVersion);
  if (!key) {
    throw new InfrastructureError(`Chave fiscal "${normalizedVersion}" não encontrada para descriptografar.`, {
      code: 'FISCAL_KEY_NOT_FOUND',
    });
  }

  const headerLength = ENVELOPE_MAGIC.byteLength;
  const ivStart = headerLength;
  const authTagStart = ivStart + IV_BYTE_LENGTH;
  const ciphertextStart = authTagStart + AUTH_TAG_BYTE_LENGTH;

  if (
    payload.byteLength < ciphertextStart ||
    !payload.subarray(0, headerLength).equals(ENVELOPE_MAGIC)
  ) {
    throw new InfrastructureError('Envelope criptografado de documento fiscal inválido ou truncado.', {
      code: 'FISCAL_DECRYPT_FAILED',
    });
  }

  const iv = payload.subarray(ivStart, authTagStart);
  const authTag = payload.subarray(authTagStart, ciphertextStart);
  const ciphertext = payload.subarray(ciphertextStart);

  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(normalizedVersion, 'utf8'));
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch (cause) {
    throw new InfrastructureError('Falha ao autenticar/descriptografar documento fiscal.', {
      code: 'FISCAL_DECRYPT_FAILED',
      cause,
    });
  }
}
