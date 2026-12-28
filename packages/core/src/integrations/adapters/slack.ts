import { z } from "zod";
import { assertUrlAllowed } from "../../executor/ssrf.js";
import type { IntegrationAdapter, TaskwareEvent } from "../types.js";

export const slackConfigSchema = z.object({
  webhookUrl: z.string().url("Slack webhookUrl must be a valid URL"),
  channelLabel: z.string().max(80).optional(),
});

export type SlackConfig = z.infer<typeof slackConfigSchema>;

function eventEmoji(type: TaskwareEvent["type"]): string {
  if (type.endsWith(".completed")) return "✅";
  if (type.endsWith(".failed")) return "❌";
  if (type.endsWith(".waiting_agent")) return "🤖";
  if (type.endsWith(".cancelled")) return "⚠️";
  return "🚀";
}

function eventTitle(event: TaskwareEvent): string {
  const emoji = eventEmoji(event.type);
  if (event.batch) {
    return `${emoji} Batch ${event.batch.name} — ${event.type}`;
  }
  if (event.task) {
    return `${emoji} Task ${event.task.id.slice(0, 8)} — ${event.type}`;
  }
  return `${emoji} Taskware — ${event.type}`;
}

export const slackAdapter: IntegrationAdapter<SlackConfig> = {
  type: "slack",
  label: "Slack",
  description: "Send rich Block Kit alerts to a Slack channel via Incoming Webhook.",
  configSchema: slackConfigSchema,

  extractSafeMeta(config) {
    return {
      host: "hooks.slack.com",
      channelLabel: config.channelLabel?.trim() || "Incoming Webhook",
    };
  },

  async validateDestination(config) {
    const parsed = new URL(config.webhookUrl);
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "hooks.slack.com" ||
      !parsed.pathname.startsWith("/services/")
    ) {
      throw new Error(
        "Slack webhookUrl must start with https://hooks.slack.com/services/"
      );
    }
    await assertUrlAllowed(config.webhookUrl);
  },

  buildRequest(config, event) {
    const title = eventTitle(event);
    const dashboardUrl = event.batch?.dashboardUrl || event.task?.dashboardUrl;

    const fields: Array<{ type: "mrkdwn"; text: string }> = [
      { type: "mrkdwn", text: `*Workflow*\n\`${event.workflow.slug}\`` },
      { type: "mrkdwn", text: `*Event*\n\`${event.type}\`` },
    ];

    if (event.batch) {
      fields.push({
        type: "mrkdwn",
        text: `*Progress*\n${event.batch.completed}/${event.batch.total} completed · ${event.batch.failed} failed`,
      });
      if (event.batch.avgDurationMs !== null) {
        fields.push({
          type: "mrkdwn",
          text: `*Avg Duration*\n${(event.batch.avgDurationMs / 1000).toFixed(2)}s`,
        });
      }
    } else if (event.task) {
      fields.push({
        type: "mrkdwn",
        text: `*Status*\n${event.task.status}`,
      });
      if (event.task.stepKey) {
        fields.push({
          type: "mrkdwn",
          text: `*Step*\n\`${event.task.stepKey}\``,
        });
      }
    }

    const blocks: Array<Record<string, unknown>> = [
      {
        type: "header",
        text: { type: "plain_text", text: title.slice(0, 150), emoji: true },
      },
      { type: "section", fields },
    ];

    if (event.task?.errorSummary) {
      blocks.push({
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*Error*\n\`\`\`${event.task.errorSummary.slice(0, 600)}\`\`\``,
        },
      });
    }

    if (event.failures && event.failures.length > 0) {
      const lines = event.failures
        .slice(0, 3)
        .map(
          (f) =>
            `• \`${f.taskId.slice(0, 8)}\`${f.stepKey ? ` [${f.stepKey}]` : ""}: ${f.error.slice(0, 140)}`
        )
        .join("\n");
      blocks.push({
        type: "section",
        text: { type: "mrkdwn", text: `*Top Failures*\n${lines}` },
      });
    }

    if (dashboardUrl) {
      blocks.push({
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "Open in Taskware", emoji: true },
            url: dashboardUrl,
          },
        ],
      });
    }

    return {
      url: config.webhookUrl,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: title, blocks }),
    };
  },
};
