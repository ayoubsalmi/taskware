import { discordAdapter } from "./adapters/discord.js";
import { slackAdapter } from "./adapters/slack.js";
import { webhookAdapter } from "./adapters/webhook.js";
import type { IntegrationAdapter, IntegrationType } from "./types.js";

const ADAPTERS: Record<IntegrationType, IntegrationAdapter<any>> = {
  slack: slackAdapter,
  discord: discordAdapter,
  webhook: webhookAdapter,
};

export function getIntegrationAdapter(type: IntegrationType): IntegrationAdapter<any> {
  const adapter = ADAPTERS[type];
  if (!adapter) throw new Error(`Unsupported integration type: "${type}".`);
  return adapter;
}

export function listIntegrationTypes() {
  return Object.values(ADAPTERS).map((a) => ({
    type: a.type,
    label: a.label,
    description: a.description,
  }));
}
