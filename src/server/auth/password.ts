/**
 * Password hashing with argon2id (OWASP 2024 parameters: m=19 MiB, t=2, p=1).
 * Hashes are PHC strings ("$argon2id$v=19$m=19456,t=2,p=1$…") so parameters travel with them;
 * needsRehash() upgrades old hashes transparently on the next successful login.
 */
import { hash, parseOptions, verify } from "@node-rs/argon2";

const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1, outputLen: 32 } as const;

export const PASSWORD_MIN_LENGTH = 10;

/**
 * A real hash of a random password. Verifying against it when the user doesn't exist keeps
 * response time the same, so login timing can't reveal which emails have accounts.
 */
let dummyHash: Promise<string> | undefined;
export function getDummyHash() {
  dummyHash ??= hash(`dummy-${Math.random()}`, OPTIONS);
  return dummyHash;
}

export async function hashPassword(password: string): Promise<string> {
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw new Error(`Password must be at least ${PASSWORD_MIN_LENGTH} characters`);
  }
  return hash(password.normalize("NFKC"), OPTIONS);
}

export async function verifyPassword(
  password: string,
  stored: string | null | undefined,
): Promise<boolean> {
  if (!stored?.startsWith("$argon2")) {
    await verify(await getDummyHash(), password).catch(() => false);
    return false;
  }
  try {
    return await verify(stored, password.normalize("NFKC"));
  } catch {
    return false;
  }
}

/** True when the stored hash uses weaker parameters than today's. */
export function needsRehash(stored: string): boolean {
  try {
    const p = parseOptions(stored);
    return (
      p.memoryCost < OPTIONS.memoryCost ||
      p.timeCost < OPTIONS.timeCost ||
      p.parallelism < OPTIONS.parallelism
    );
  } catch {
    return true;
  }
}
