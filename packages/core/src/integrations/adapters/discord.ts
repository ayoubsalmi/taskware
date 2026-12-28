import { z } from "zod";
import { assertUrlAllowed } from "../../executor/ssrf.js";
import type { IntegrationAdapter, TaskwareEvent } from "../types.js";

export const discordConfigSchema = z.object({
  webhookUrl: z.string().url("Discord webhookUrl must be a valid URL"),
  username: z.string().max(80).optional(),
});

export type DiscordConfig = z.infer<typeof discordConfigSchema>;

function eventColor(type: TaskwareEvent["type"]): number {
  if (type.endsWith(".completed")) return 0x10b981;
  if (type.endsWith(".failed")) return 0xef4444;
  if (type.endsWith(".waiting_agent")) return 0x7c3aed;
  if (type.endsWith(".cancelled")) return 0xf59e0b;
  return 0x3b82f6;
}

export const discordAdapter: IntegrationAdapter<DiscordConfig> = {
  type: "discord",
  label: "Discord",
  description: "Post color-coded Embed notifications to a Discord channel webhook.",
  configSchema: discordConfigSchema,

  extractSafeMeta(config) {
    const parsed = new URL(config.webhookUrl);
    return {
      host: parsed.hostname,
      username: config.username?.trim() || "Taskware",
    };
  },

  async validateDestination(config) {
    const parsed = new URL(config.webhookUrl);
    const validHost =
      parsed.hostname === "discord.com" || parsed.hostname === "discordapp.com";
    if (
      parsed.protocol !== "https:" ||
      !validHost ||
      !parsed.pathname.startsWith("/api/webhooks/")
    ) {
      throw new Error(
        "Discord webhookUrl must start with https://discord.com/api/webhooks/"
      );
    }
    await assertUrlAllowed(config.webhookUrl);
  },

  buildRequest(config, event) {
    const dashboardUrl = event.batch?.dashboardUrl || event.task?.dashboardUrl;
    const fields: Array<{ name: string; value: string; inline?: boolean }> = [
      { name: "Workflow", value: `\`${event.workflow.slug}\``, inline: true },
      { name: "Event", value: `\`${event.type}\``, inline: true },
    ];

    if (event.batch) {
      fields.push({
        name: "Progress",
        value: `${event.batch.completed}/${event.batch.total} completed · ${event.batch.failed} failed`,
        inline: false,
      });
    } else if (event.task) {
      fields.push({ name: "Status", value: event.task.status, inline: true });
      if (event.task.stepKey) {
        fields.push({ name: "Step", value: `\`${event.task.stepKey}\``, inline: true });
      }
      if (event.task.errorSummary) {
        fields.push({
          name: "Error",
          value: event.task.errorSummary.slice(0, 500),
          inline: false,
        });
      }
    }

    if (event.failures && event.failures.length > 0) {
      fields.push({
        name: "Top Failures",
        value: event.failures
          .slice(0, 3)
          .map(
            (f) =>
              `• \`${f.taskId.slice(0, 8)}\`${f.stepKey ? ` [${f.stepKey}]` : ""}: ${f.error.slice(0, 120)}`
          )
          .join("\n"),
        inline: false,
      });
    }

    const title = event.batch
      ? `Batch ${event.batch.name} — ${event.type}`
      : event.task
        ? `Task ${event.task.id.slice(0, 8)} — ${event.type}`
        : `Taskware — ${event.type}`;

    return {
      url: config.webhookUrl,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: config.username?.trim() || "Taskware",
        embeds: [
          {
            title: title.slice(0, 250),
            color: eventColor(event.type),
            ...(dashboardUrl ? { url: dashboardUrl } : {}),
            fields,
            timestamp: event.occurredAt,
          },
        ],
      }),
    };
  },
};
