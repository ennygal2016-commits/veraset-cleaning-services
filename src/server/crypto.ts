/**
 * Field-level encryption for sensitive columns (*Enc): access/alarm codes, staff SIN, bank details.
 *
 * AES-256-GCM with a random 96-bit IV per value. Stored format:
 *   v1.<base64(iv[12] | authTag[16] | ciphertext)>
 * The "v1" key version lets us rotate ENCRYPTION_KEY later (decrypt with old, re-encrypt with new).
 *
 * Optional `context` is bound as additional authenticated data (AAD), e.g. "Property.accessCode".
 * A ciphertext copied into a different column then fails to decrypt instead of leaking.
 *
 * Decrypting is a privileged action: callers must check the reveal permission and write an
 * audit entry (see CLAUDE.md). This module only does the cryptography.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

export class DecryptionError extends Error {
  constructor(message = "Unable to decrypt value") {
    super(message);
    this.name = "DecryptionError";
  }
}

export type FieldCipher = {
  encrypt(plaintext: string, context?: string): string;
  decrypt(payload: string, context?: string): string;
};

/** Build a cipher from a base64-encoded 32-byte key. */
export function createFieldCipher(keyBase64: string): FieldCipher {
  const key = Buffer.from(keyBase64, "base64");
  if (key.length !== 32) throw new Error("ENCRYPTION_KEY must decode to exactly 32 bytes");

  return {
    encrypt(plaintext, context) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
      if (context) cipher.setAAD(Buffer.from(context, "utf8"));
      const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return `${VERSION}.${Buffer.concat([iv, tag, ciphertext]).toString("base64")}`;
    },

    decrypt(payload, context) {
      const dot = payload.indexOf(".");
      if (dot === -1 || payload.slice(0, dot) !== VERSION) {
        throw new DecryptionError("Unknown ciphertext format");
      }
      const raw = Buffer.from(payload.slice(dot + 1), "base64");
      if (raw.length < IV_BYTES + TAG_BYTES) throw new DecryptionError("Ciphertext too short");

      const iv = raw.subarray(0, IV_BYTES);
      const tag = raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
      const ciphertext = raw.subarray(IV_BYTES + TAG_BYTES);
      try {
        const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
        if (context) decipher.setAAD(Buffer.from(context, "utf8"));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
      } catch {
        // Wrong key, wrong context, or tampered data. Never include the payload in the message.
        throw new DecryptionError();
      }
    },
  };
}

let defaultCipher: FieldCipher | undefined;

function getDefaultCipher(): FieldCipher {
  if (!defaultCipher) {
    const key = process.env.ENCRYPTION_KEY;
    if (!key) throw new Error("ENCRYPTION_KEY is not set");
    defaultCipher = createFieldCipher(key);
  }
  return defaultCipher;
}

/** Encrypt with ENCRYPTION_KEY. */
export function encrypt(plaintext: string, context?: string): string {
  return getDefaultCipher().encrypt(plaintext, context);
}

/** Decrypt with ENCRYPTION_KEY. Throws DecryptionError on tampering or a context mismatch. */
export function decrypt(payload: string, context?: string): string {
  return getDefaultCipher().decrypt(payload, context);
}

/** Null-safe helpers for optional columns. */
export function encryptOptional(value: string | null | undefined, context?: string): string | null {
  return value == null || value === "" ? null : encrypt(value, context);
}

export function decryptOptional(
  payload: string | null | undefined,
  context?: string,
): string | null {
  return payload == null ? null : decrypt(payload, context);
}

/** Show only the last `visible` characters, e.g. SIN "•••••6789". Safe for list views. */
export function mask(value: string, visible = 4): string {
  const tail = value.slice(-visible);
  return `${"•".repeat(Math.max(0, value.length - visible))}${tail}`;
}
