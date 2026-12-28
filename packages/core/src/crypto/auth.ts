import crypto from "node:crypto";

const DEV_FALLBACK_SESSION_SECRET = "taskware-dev-only-insecure-session-secret";
const KNOWN_INSECURE_SESSION_SECRETS = new Set([
  DEV_FALLBACK_SESSION_SECRET,
  "dev-session-secret-change-me-in-production-32b",
]);
const DEFAULT_SESSION_TTL_SEC = 60 * 60 * 24 * 7; // 7 days

function getSessionSecret(): string {
  const secret = process.env.TASKWARE_SESSION_SECRET;
  if (process.env.NODE_ENV === "production") {
    if (!secret || secret.length < 24 || KNOWN_INSECURE_SESSION_SECRETS.has(secret)) {
      throw new Error(
        "TASKWARE_SESSION_SECRET must be set to a strong secret (>=24 chars) in production."
      );
    }
    return secret;
  }
  return secret || DEV_FALLBACK_SESSION_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function verifyAdminPassword(provided: string, configuredPlaintext: string): boolean {
  const a = Buffer.from(crypto.createHash("sha256").update(provided).digest());
  const b = Buffer.from(crypto.createHash("sha256").update(configuredPlaintext).digest());
  return crypto.timingSafeEqual(a, b);
}

export interface SessionPayload {
  uid?: string;
  email: string;
  tv?: number;
  exp: number;
}

export function signSessionToken(
  subject: string | { uid?: string; email: string; tv?: number },
  ttlSeconds: number = DEFAULT_SESSION_TTL_SEC
): string {
  const email = typeof subject === "string" ? subject : subject.email;
  const uid = typeof subject === "string" ? undefined : subject.uid;
  const tv = typeof subject === "string" ? undefined : subject.tv;
  const payload: SessionPayload = {
    ...(uid !== undefined ? { uid } : {}),
    email,
    ...(tv !== undefined ? { tv } : {}),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (!payload.email || typeof payload.exp !== "number") return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey).digest("hex");
}

export function generateApiKey(): { rawKey: string; prefix: string; hash: string } {
  const rawKey = `tw_live_${crypto.randomBytes(24).toString("base64url")}`;
  return {
    rawKey,
    prefix: rawKey.slice(0, 14),
    hash: hashApiKey(rawKey),
  };
}
