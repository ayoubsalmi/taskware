import crypto from "node:crypto";
import { z } from "zod";
import { assertUrlAllowed } from "../../executor/ssrf.js";
import type { IntegrationAdapter } from "../types.js";

export const webhookConfigSchema = z.object({
  url: z.string().url("Webhook url must be a valid URL"),
  signingSecret: z.string().max(256).optional(),
  customHeaders: z.record(z.string()).optional(),
});

export type WebhookConfig = z.infer<typeof webhookConfigSchema>;

export const webhookAdapter: IntegrationAdapter<WebhookConfig> = {
  type: "webhook",
  label: "Signed Webhook",
  description:
    "Send canonical TaskwareEvent JSON to any HTTP endpoint with optional HMAC-SHA256 signature verification.",
  configSchema: webhookConfigSchema,

  extractSafeMeta(config) {
    const parsed = new URL(config.url);
    return {
      urlHost: parsed.host,
      urlPath: parsed.pathname,
      signed: Boolean(config.signingSecret && config.signingSecret.trim().length > 0),
    };
  },

  async validateDestination(config) {
    await assertUrlAllowed(config.url);
  },

  buildRequest(config, event, deliveryId) {
    const body = JSON.stringify(event);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const headers: Record<string, string> = {
      ...(config.customHeaders ?? {}),
      "Content-Type": "application/json",
      "User-Agent": "Taskware-Webhook/1.0",
      "X-Taskware-Event": event.type,
      "X-Taskware-Delivery": deliveryId,
      "X-Taskware-Timestamp": timestamp,
    };

    const secret = config.signingSecret?.trim();
    if (secret) {
      const mac = crypto
        .createHmac("sha256", secret)
        .update(`${timestamp}.${body}`)
        .digest("hex");
      headers["X-Taskware-Signature-256"] = `sha256=${mac}`;
    }

    return { url: config.url, headers, body };
  },
};
