import crypto from 'node:crypto';
import { InfrastructureError } from '@/lib/errors';
import { decryptFiscalDoc, encryptFiscalDoc, parseFiscalEncryptionKeys } from './fiscalCrypto';

function makeKey(): string {
  return crypto.randomBytes(32).toString('base64');
}

describe('fiscalCrypto', () => {
  const keyV1 = makeKey();
  const keyV2 = makeKey();

  describe('parseFiscalEncryptionKeys', () => {
    it('parses a single versioned key and marks it as active', () => {
      const keyring = parseFiscalEncryptionKeys(`v1:${keyV1}`);
      expect(keyring.activeVersion).toBe('v1');
      expect(keyring.keysByVersion.get('v1')).toEqual(Buffer.from(keyV1, 'base64'));
    });

    it('uses the newest (last) key version as active while keeping prior versions for decryption', () => {
      const keyring = parseFiscalEncryptionKeys(`v1:${keyV1}, v2:${keyV2}`);
      expect(keyring.activeVersion).toBe('v2');
      expect(keyring.keysByVersion.size).toBe(2);
    });

    it.each([
      ['empty string', ''],
      ['whitespace only', '   '],
      ['missing version prefix', keyV1],
      ['empty version', `:${keyV1}`],
      ['short key (16 bytes)', `v1:${crypto.randomBytes(16).toString('base64')}`],
      ['duplicate key version', `v1:${keyV1},v1:${keyV2}`],
    ])('throws InfrastructureError on invalid keyring: %s', (_label, raw) => {
      expect(() => parseFiscalEncryptionKeys(raw)).toThrow(InfrastructureError);
    });
  });

  describe('encryptFiscalDoc / decryptFiscalDoc', () => {
    it('round-trips plaintext XML and PDF bytes with the active key version', () => {
      const xml = Buffer.from('<nfeProc versao="4.00"><NFe>conteúdo fiscal</NFe></nfeProc>', 'utf8');
      const keys = `v1:${keyV1}`;

      const encrypted = encryptFiscalDoc(xml, keys);

      expect(encrypted.keyVersion).toBe('v1');
      expect(encrypted.body.equals(xml)).toBe(false);
      expect(encrypted.body.includes(xml)).toBe(false);

      const decrypted = decryptFiscalDoc(encrypted.body, encrypted.keyVersion, keys);
      expect(decrypted).toEqual(xml);
    });

    it('decrypts older objects after key rotation while encrypting new ones with the newest key', () => {
      const xml = Buffer.from('<nfeProc>v1-doc</nfeProc>', 'utf8');
      const oldPayload = encryptFiscalDoc(xml, `v1:${keyV1}`);
      expect(oldPayload.keyVersion).toBe('v1');

      const rotatedKeys = `v1:${keyV1},v2:${keyV2}`;
      expect(decryptFiscalDoc(oldPayload.body, oldPayload.keyVersion, rotatedKeys)).toEqual(xml);

      const newPayload = encryptFiscalDoc(xml, rotatedKeys);
      expect(newPayload.keyVersion).toBe('v2');
      expect(decryptFiscalDoc(newPayload.body, newPayload.keyVersion, rotatedKeys)).toEqual(xml);
    });

    it('uses a distinct random IV on every encryption call', () => {
      const xml = Buffer.from('<nfeProc>same-input</nfeProc>', 'utf8');
      const keys = `v1:${keyV1}`;

      const first = encryptFiscalDoc(xml, keys);
      const second = encryptFiscalDoc(xml, keys);

      expect(first.iv.equals(second.iv)).toBe(false);
      expect(first.body.equals(second.body)).toBe(false);
    });

    it('throws InfrastructureError when the key version is unknown', () => {
      const xml = Buffer.from('<nfeProc/>', 'utf8');
      const encrypted = encryptFiscalDoc(xml, `v1:${keyV1}`);

      expect(() => decryptFiscalDoc(encrypted.body, 'v99', `v1:${keyV1}`)).toThrow(InfrastructureError);
      expect(() => decryptFiscalDoc(encrypted.body, '', `v1:${keyV1}`)).toThrow(InfrastructureError);
    });

    it('throws InfrastructureError when the wrong key version is supplied', () => {
      const xml = Buffer.from('<nfeProc/>', 'utf8');
      const rotatedKeys = `v1:${keyV1},v2:${keyV2}`;
      const encrypted = encryptFiscalDoc(xml, rotatedKeys);
      expect(encrypted.keyVersion).toBe('v2');

      expect(() => decryptFiscalDoc(encrypted.body, 'v1', rotatedKeys)).toThrow(InfrastructureError);
    });

    it('throws InfrastructureError when the ciphertext or auth tag is tampered with', () => {
      const xml = Buffer.from('<nfeProc>authentic</nfeProc>', 'utf8');
      const keys = `v1:${keyV1}`;
      const encrypted = encryptFiscalDoc(xml, keys);

      const tamperedCiphertext = Buffer.from(encrypted.body);
      tamperedCiphertext[tamperedCiphertext.length - 1] ^= 0xff;
      expect(() => decryptFiscalDoc(tamperedCiphertext, encrypted.keyVersion, keys)).toThrow(InfrastructureError);

      const truncated = encrypted.body.subarray(0, 10);
      expect(() => decryptFiscalDoc(truncated, encrypted.keyVersion, keys)).toThrow(InfrastructureError);
    });
  });
});
