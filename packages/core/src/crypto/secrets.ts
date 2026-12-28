import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const PREFIX = "v1:";
const DEV_FALLBACK_KEY = "taskware-dev-only-insecure-encryption-key-do-not-use-in-prod";
const KNOWN_INSECURE_KEYS = new Set([
  DEV_FALLBACK_KEY,
  "dev-encryption-key-change-me-in-production-32b",
]);

function getEncryptionKey(): Buffer {
  const raw = process.env.TASKWARE_ENCRYPTION_KEY;
  if (process.env.NODE_ENV === "production") {
    if (!raw || raw.length < 24 || KNOWN_INSECURE_KEYS.has(raw)) {
      throw new Error(
        "TASKWARE_ENCRYPTION_KEY must be set to a strong secret (>=24 chars) in production."
      );
    }
    return crypto.createHash("sha256").update(raw).digest();
  }
  return crypto.createHash("sha256").update(raw || DEV_FALLBACK_KEY).digest();
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecret(payload: string): string {
  if (!payload.startsWith(PREFIX)) {
    throw new Error("Invalid encrypted secret format.");
  }
  const parts = payload.slice(PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("Malformed encrypted secret payload.");
  }
  const [ivHex, authTagHex, cipherHex] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(cipherHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function redactSecrets<T>(value: T, secretValues: Iterable<string>): T {
  const needleSet = new Set<string>();
  for (const s of secretValues) {
    if (typeof s === "string" && s.length >= 4) {
      needleSet.add(s);
      const encoded = encodeURIComponent(s);
      if (encoded !== s) needleSet.add(encoded);
    }
  }
  const needles = Array.from(needleSet);
  if (needles.length === 0) return value;
  // Sort longest first so partial overlaps don't leave fragments
  needles.sort((a, b) => b.length - a.length);

  function redactString(input: string): string {
    let out = input;
    for (const secret of needles) {
      if (out.includes(secret)) {
        out = out.split(secret).join("[REDACTED]");
      }
    }
    return out;
  }

  function walk(node: unknown): unknown {
    if (typeof node === "string") return redactString(node);
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === "object") {
      const result: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        result[k] = walk(v);
      }
      return result;
    }
    return node;
  }

  return walk(value) as T;
}
