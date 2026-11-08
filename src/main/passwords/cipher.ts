/** Ciphers for the password store. */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import type { PasswordCipher } from './store'

/** The OS key store (macOS: a "Lumen Safe Storage" Keychain item). Call only after app ready. */
export function safeStorageCipher(): PasswordCipher {
  // Imported lazily so unit tests never load Electron.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { safeStorage } = require('electron') as typeof import('electron')
  return {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (p) => safeStorage.encryptString(p),
    decrypt: (b) => safeStorage.decryptString(b),
  }
}

/** Tests and LUMEN_TEST runs: AES-256-GCM with a key that lives only in this process (no Keychain prompt). */
export function memoryCipher(key: Buffer = randomBytes(32)): PasswordCipher {
  return {
    available: () => true,
    encrypt: (p) => {
      const iv = randomBytes(12)
      const c = createCipheriv('aes-256-gcm', key, iv)
      const body = Buffer.concat([c.update(p, 'utf8'), c.final()])
      return Buffer.concat([iv, c.getAuthTag(), body])
    },
    decrypt: (b) => {
      const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12))
      d.setAuthTag(b.subarray(12, 28))
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
    },
  }
}
