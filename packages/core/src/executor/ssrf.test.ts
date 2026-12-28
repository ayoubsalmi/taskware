import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { assertUrlAllowed, fetchWithSsrfGuard, isPrivateIpAddress } from "./ssrf.js";

describe("executor/ssrf", () => {
  it("identifies private and metadata IP addresses", () => {
    assert.equal(isPrivateIpAddress("127.0.0.1"), true);
    assert.equal(isPrivateIpAddress("10.0.0.5"), true);
    assert.equal(isPrivateIpAddress("172.16.1.2"), true);
    assert.equal(isPrivateIpAddress("192.168.1.1"), true);
    assert.equal(isPrivateIpAddress("169.254.169.254"), true);
    assert.equal(isPrivateIpAddress("::1"), true);
    assert.equal(isPrivateIpAddress("8.8.8.8"), false);
  });

  it("blocks non-http protocols and private hosts when disallowed", async () => {
    await assert.rejects(() => assertUrlAllowed("file:///etc/passwd", true));
    await assert.rejects(() => assertUrlAllowed("http://127.0.0.1:4001/test", false));
    await assert.rejects(() => assertUrlAllowed("http://169.254.169.254/latest/meta-data", false));
    const ok = await assertUrlAllowed("http://127.0.0.1:4001/test", true);
    assert.equal(ok.hostname, "127.0.0.1");
  });

  it("blocks disallowed redirects in fetchWithSsrfGuard", async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as { port: number };
    try {
      await assert.rejects(
        () =>
          fetchWithSsrfGuard(
            `http://127.0.0.1:${addr.port}/start`,
            { method: "GET" },
            { maxRedirects: 0, allowPrivateNetworks: true }
          ),
        /Redirects are not allowed/
      );
    } finally {
      server.close();
    }
  });
});
