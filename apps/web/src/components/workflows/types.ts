import type { StepIconType } from "@/components/ui/WorkflowIcons";

export interface WorkflowSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  stepCount: number;
  isActive: boolean;
  createdAt?: string;
}

export interface WorkflowStepDraft {
  id: string;
  stepKey: string;
  name: string;
  orderIndex: number;
  dependsOn: string[] | null;
  runIf: string;
  executorType: "http" | "agent";
  instructions: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  urlTemplate: string;
  queryTemplate: Record<string, string>;
  headersTemplate: Record<string, string>;
  mappingMode: "passthrough" | "template";
  bodyTemplateText: string;
  timeoutSeconds: number;
  maxRetries: number;
  retryBackoffSec: number;
  retryOnStatusesText: string;
  inputSchema: Record<string, unknown>;
  outputSchemaText: string;
  outputExtractPath: string;
  isActive: boolean;
  iconType: StepIconType;
}

export interface ActionPreset {
  id: string;
  stepKeyBase: string;
  name: string;
  description: string;
  executorType?: "http" | "agent";
  instructions?: string;
  method: WorkflowStepDraft["method"];
  urlTemplate: string;
  headersTemplate: Record<string, string>;
  mappingMode: "passthrough" | "template";
  bodyTemplate: Record<string, unknown> | null;
  timeoutSeconds: number;
  maxRetries: number;
  retryBackoffSec: number;
  outputSchema?: Record<string, unknown>;
  iconType: StepIconType;
}

export const DEFAULT_ACTION_PRESETS: ActionPreset[] = [
  {
    id: "preset-http-post",
    stepKeyBase: "http_post",
    name: "HTTP POST JSON",
    description: "Send the previous step JSON payload (or mapped template) to any REST endpoint.",
    method: "POST",
    urlTemplate: "https://httpbin.org/post",
    headersTemplate: { "Content-Type": "application/json" },
    mappingMode: "passthrough",
    bodyTemplate: null,
    timeoutSeconds: 30,
    maxRetries: 2,
    retryBackoffSec: 10,
    iconType: "http",
  },
  {
    id: "preset-http-get",
    stepKeyBase: "http_get",
    name: "HTTP GET Fetch",
    description: "Query a REST endpoint using URL-encoded input parameters.",
    method: "GET",
    urlTemplate: "https://api.example.com/search?q={{input.query | urlencode}}",
    headersTemplate: {},
    mappingMode: "passthrough",
    bodyTemplate: null,
    timeoutSeconds: 30,
    maxRetries: 2,
    retryBackoffSec: 10,
    iconType: "http",
  },
  {
    id: "preset-openai-chat",
    stepKeyBase: "llm_enrich",
    name: "OpenAI / LLM Completion",
    description: "Enrich or summarize items using an API key stored in your encrypted Secrets Vault.",
    method: "POST",
    urlTemplate: "https://api.openai.com/v1/chat/completions",
    headersTemplate: {
      "Content-Type": "application/json",
      Authorization: "Bearer {{secrets.OPENAI_API_KEY}}",
    },
    mappingMode: "template",
    bodyTemplate: {
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: "Summarize this item concisely." },
        { role: "user", content: "{{prev | json}}" },
      ],
    },
    timeoutSeconds: 60,
    maxRetries: 3,
    retryBackoffSec: 15,
    iconType: "ai",
  },
  {
    id: "preset-webhook",
    stepKeyBase: "webhook",
    name: "Webhook Notification",
    description: "Post the finalized result to Slack, Discord, or any callback webhook URL.",
    method: "POST",
    urlTemplate: "https://hooks.example.com/notify",
    headersTemplate: { "Content-Type": "application/json" },
    mappingMode: "template",
    bodyTemplate: {
      item: "{{input.item}}",
      result: "{{prev}}",
    },
    timeoutSeconds: 15,
    maxRetries: 2,
    retryBackoffSec: 5,
    iconType: "webhook",
  },
  {
    id: "preset-demo-fetch",
    stepKeyBase: "fetch",
    name: "Demo: Fetch Metadata",
    description: "Calls the bundled local demo API step 1 to retrieve mock URL & tags.",
    method: "POST",
    urlTemplate: "http://127.0.0.1:4001/step1/fetch",
    headersTemplate: { "Content-Type": "application/json" },
    mappingMode: "passthrough",
    bodyTemplate: null,
    timeoutSeconds: 30,
    maxRetries: 2,
    retryBackoffSec: 2,
    iconType: "http",
  },
  {
    id: "preset-demo-enrich",
    stepKeyBase: "enrich",
    name: "Demo: Enrich (Flaky / 422)",
    description: "Calls demo API step 2 (auto-retries 'flaky' 503, pauses on 'fail' 422).",
    method: "POST",
    urlTemplate: "http://127.0.0.1:4001/step2/enrich",
    headersTemplate: { "Content-Type": "application/json" },
    mappingMode: "template",
    bodyTemplate: {
      item: "{{input.item}}",
      sourceUrl: "{{prev.url}}",
      tags: "{{prev.tags}}",
      forcePass: "{{input.forcePass ?? false}}",
    },
    timeoutSeconds: 30,
    maxRetries: 2,
    retryBackoffSec: 2,
    iconType: "ai",
  },
  {
    id: "preset-agent-pull",
    stepKeyBase: "agent_step",
    name: "Agent Pull Step (OpenClaw / OpenCode / Local Runner)",
    description:
      "Pauses in WAITING_AGENT so an AI agent or local runner can claim the step, run code/tools on its own machine, and submit validated JSON.",
    executorType: "agent",
    instructions:
      "Process the provided input JSON locally and return a JSON object matching the outputSchema.",
    method: "POST",
    urlTemplate: "",
    headersTemplate: {},
    mappingMode: "passthrough",
    bodyTemplate: null,
    timeoutSeconds: 300,
    maxRetries: 2,
    retryBackoffSec: 10,
    outputSchema: {
      type: "object",
      required: ["summary", "score"],
      properties: {
        summary: { type: "string" },
        score: { type: "number" },
      },
    },
    iconType: "ai",
  },
];
