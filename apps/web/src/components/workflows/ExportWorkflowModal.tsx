"use client";

import React, { useState } from "react";
import { ModalDialog } from "@/components/ui/ModalDialog";

interface ExportWorkflowModalProps {
  open: boolean;
  onClose: () => void;
  workflow: {
    id: string;
    slug: string;
    name: string;
    description?: string;
    steps?: unknown[];
  } | null;
}

export function ExportWorkflowModal({ open, onClose, workflow }: ExportWorkflowModalProps) {
  const [tab, setTab] = useState<"curl" | "fetch" | "mcp" | "json">("curl");
  const [copied, setCopied] = useState<"url" | "code" | null>(null);

  if (!workflow) return null;

  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const endpointUrl = `${origin}/api/v1/workflows/${workflow.slug}/run`;

  const snippets: Record<typeof tab, string> = {
    curl: `curl -X POST "${endpointUrl}" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -d '{
    "input": { "item": "alpha" },
    "autoResume": true,
    "waitForResult": false
  }'`,
    fetch: `fetch("${endpointUrl}", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": "YOUR_API_KEY"
  },
  body: JSON.stringify({
    input: { item: "alpha" },
    autoResume: true,
    waitForResult: false
  })
})
  .then((res) => res.json())
  .then((data) => console.log(data));`,
    mcp: JSON.stringify(
      {
        tool: "run_batch",
        arguments: {
          workflow: workflow.slug,
          name: `${workflow.name} Batch`,
          concurrency: 3,
          inputs: [{ item: "alpha" }, { item: "beta-flaky" }, { item: "gamma-fail" }],
        },
      },
      null,
      2
    ),
    json: JSON.stringify(
      {
        slug: workflow.slug,
        name: workflow.name,
        description: workflow.description ?? "",
        steps: workflow.steps ?? [],
      },
      null,
      2
    ),
  };

  const copyText = (text: string, field: "url" | "code") => {
    void navigator.clipboard.writeText(text);
    setCopied(field);
    setTimeout(() => setCopied(null), 1800);
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Export Workflow as API / MCP"
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Trigger <strong className="text-gray-900 dark:text-white">{workflow.name}</strong> from cURL, application code, or any MCP-enabled AI agent.
        </p>

        <div>
          <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-gray-400">
            REST Endpoint URL
          </label>
          <div className="flex items-center gap-2">
            <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
              POST
            </span>
            <input
              type="text"
              readOnly
              value={endpointUrl}
              className="w-full rounded-lg border border-gray-200 bg-gray-950 px-3 py-2 font-mono text-xs text-brand-300 focus:outline-none dark:border-gray-800"
            />
            <button
              type="button"
              onClick={() => copyText(endpointUrl, "url")}
              className="shrink-0 rounded-lg bg-brand-500 px-3 py-2 text-xs font-semibold text-white transition hover:bg-brand-600 cursor-pointer"
            >
              {copied === "url" ? "Copied!" : "Copy URL"}
            </button>
          </div>
        </div>

        <div className="pt-1">
          <div className="flex items-center justify-between border-b border-gray-200 pb-2 dark:border-gray-800">
            <div className="flex flex-wrap gap-1.5">
              {(["curl", "fetch", "mcp", "json"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold uppercase transition cursor-pointer ${
                    tab === t
                      ? "bg-brand-500 text-white"
                      : "text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-white"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => copyText(snippets[tab], "code")}
              className="text-xs font-semibold text-brand-500 hover:text-brand-400 cursor-pointer"
            >
              {copied === "code" ? "✓ Copied" : "Copy Snippet"}
            </button>
          </div>

          <pre className="mt-3 max-h-64 overflow-auto rounded-xl border border-gray-200 bg-gray-950 p-4 font-mono text-xs leading-relaxed text-gray-200 custom-scrollbar dark:border-gray-800">
            {snippets[tab]}
          </pre>
        </div>
      </div>
    </ModalDialog>
  );
}
