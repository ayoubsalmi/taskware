import dns from "node:dns/promises";
import net from "node:net";

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::1" || normalized === "::") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // fc00::/7 unique local
  if (
    normalized.startsWith("fe8") ||
    normalized.startsWith("fe9") ||
    normalized.startsWith("fea") ||
    normalized.startsWith("feb")
  ) {
    return true; // fe80::/10 link-local
  }
  if (normalized.startsWith("::ffff:")) {
    return isPrivateIpv4(normalized.slice(7));
  }
  return false;
}

export function isPrivateIpAddress(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return true;
}

export function allowPrivateNetworksFromEnv(): boolean {
  if (process.env.ALLOW_PRIVATE_NETWORKS === "true") return true;
  if (process.env.ALLOW_PRIVATE_NETWORKS === "false") return false;
  return process.env.NODE_ENV !== "production";
}

export async function fetchWithSsrfGuard(
  url: string,
  init: RequestInit,
  options?: { maxRedirects?: number; allowPrivateNetworks?: boolean }
): Promise<Response> {
  const maxRedirects = options?.maxRedirects ?? 3;
  const allowPrivate = options?.allowPrivateNetworks;
  let currentUrl = url;
  let currentMethod = (init.method || "GET").toUpperCase();
  let currentBody = init.body;
  const currentHeaders = new Headers(init.headers);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertUrlAllowed(currentUrl, allowPrivate);
    const res = await fetch(currentUrl, {
      ...init,
      method: currentMethod,
      headers: currentHeaders,
      body: currentMethod !== "GET" && currentMethod !== "HEAD" ? currentBody : undefined,
      redirect: "manual",
    });

    if (
      res.status !== 301 &&
      res.status !== 302 &&
      res.status !== 303 &&
      res.status !== 307 &&
      res.status !== 308
    ) {
      return res;
    }

    const location = res.headers.get("location");
    if (!location) return res;

    if (maxRedirects <= 0) {
      throw new Error("Redirects are not allowed for this request.");
    }
    if (hop >= maxRedirects) {
      throw new Error(`Too many redirects (max ${maxRedirects}).`);
    }

    const nextUrl = new URL(location, currentUrl).toString();
    await assertUrlAllowed(nextUrl, allowPrivate);

    if (new URL(nextUrl).origin !== new URL(currentUrl).origin) {
      currentHeaders.delete("authorization");
      currentHeaders.delete("x-api-key");
      currentHeaders.delete("cookie");
    }

    if (
      res.status === 303 ||
      ((res.status === 301 || res.status === 302) && currentMethod === "POST")
    ) {
      currentMethod = "GET";
      currentBody = undefined;
    }

    currentUrl = nextUrl;
  }

  throw new Error(`Too many redirects (max ${maxRedirects}).`);
}

export async function assertUrlAllowed(
  urlStr: string,
  allowPrivateNetworks: boolean = allowPrivateNetworksFromEnv()
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error(`Invalid URL: "${urlStr}"`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}". Only http: and https: are allowed.`);
  }

  if (allowPrivateNetworks) {
    return parsed;
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  if (hostname.toLowerCase() === "localhost") {
    throw new Error(`Blocked request to private host "${hostname}" (ALLOW_PRIVATE_NETWORKS=false).`);
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateIpAddress(hostname)) {
      throw new Error(`Blocked request to private IP "${hostname}" (ALLOW_PRIVATE_NETWORKS=false).`);
    }
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true });
  if (records.length === 0) {
    throw new Error(`Could not resolve hostname "${hostname}".`);
  }
  for (const rec of records) {
    if (isPrivateIpAddress(rec.address)) {
      throw new Error(
        `Blocked request to "${hostname}" resolving to private IP "${rec.address}" (ALLOW_PRIVATE_NETWORKS=false).`
      );
    }
  }

  return parsed;
}
