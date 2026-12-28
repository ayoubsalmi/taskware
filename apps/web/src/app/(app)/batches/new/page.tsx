"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  NotificationPicker,
  type NotificationBindingDraft,
} from "@/components/integrations/NotificationPicker";

interface WorkflowOpt {
  id: string;
  slug: string;
  name: string;
  stepCount: number;
  inputSchema?: Record<string, unknown>;
  defaultNotifications?: NotificationBindingDraft[];
}

function sampleFromSchema(schema?: Record<string, unknown>): Record<string, unknown> {
  const props = schema?.properties;
  if (!props || typeof props !== "object") return { item: "example" };
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(props as Record<string, unknown>)) {
    const def = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if ("default" in def) out[key] = def.default;
    else if (def.type === "number" || def.type === "integer") out[key] = 0;
    else if (def.type === "boolean") out[key] = false;
    else if (def.type === "array") out[key] = [];
    else out[key] = key;
  }
  return out;
}

function parseCsvToObjects(text: string): Record<string, unknown>[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
  return lines.slice(1).map((line) => {
    const cols = line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    const obj: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      obj[h] = cols[i] ?? "";
    });
    return obj;
  });
}

function NewBatchInner() {
  const router = useRouter();
  const params = useSearchParams();
  const preselected = params.get("workflow") || "";

  const [workflows, setWorkflows] = useState<WorkflowOpt[]>([]);
  const [workflowSlug, setWorkflowSlug] = useState(preselected);
  const [name, setName] = useState("Demo Batch Run");
  const [rawJson, setRawJson] = useState(
    JSON.stringify(
      [{ item: "alpha" }, { item: "beta-flaky" }, { item: "gamma-fail" }, { item: "delta" }],
      null,
      2
    )
  );
  const [concurrency, setConcurrency] = useState(2);
  const [cronExpression, setCronExpression] = useState("");
  const [notifications, setNotifications] = useState<NotificationBindingDraft[]>([]);
  const [error, setError] = useState("");
  const [details, setDetails] = useState<Array<{ path?: string; message: string }>>([]);
  const [submitting, setSubmitting] = useState(false);

  const activeWorkflow = workflows.find((w) => w.slug === workflowSlug || w.id === workflowSlug);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/v1/workflows");
      if (!res.ok) return;
      const json = await res.json();
      const list = ((json.data ?? json).workflows || []) as WorkflowOpt[];
      setWorkflows(list);
      const selected = preselected ? list.find((w) => w.slug === preselected) : list[0];
      if (!preselected && list.length > 0) setWorkflowSlug(list[0].slug);
      if (selected?.defaultNotifications) {
        setNotifications(selected.defaultNotifications);
      }
    })();
  }, [preselected]);

  let parsedPreview: { valid: boolean; count: number; msg?: string } = { valid: true, count: 0 };
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) {
      parsedPreview = { valid: false, count: 0, msg: "Root value must be a JSON array of objects." };
    } else if (parsed.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
      parsedPreview = { valid: false, count: 0, msg: "Every entry must be a JSON object ({ ... })." };
    } else {
      parsedPreview = { valid: true, count: parsed.length };
    }
  } catch (err) {
    parsedPreview = { valid: false, count: 0, msg: err instanceof Error ? err.message : "Invalid JSON" };
  }

  const handleWorkflowChange = (slug: string) => {
    setWorkflowSlug(slug);
    setError("");
    setDetails([]);
    const wf = workflows.find((w) => w.slug === slug);
    if (wf && slug !== "demo-enrichment") {
      setRawJson(JSON.stringify([sampleFromSchema(wf.inputSchema)], null, 2));
    }
    setNotifications(wf?.defaultNotifications ?? []);
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawJson(JSON.stringify(parseCsvToObjects(String(reader.result || "")), null, 2));
    };
    reader.readAsText(file);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setDetails([]);
    if (!parsedPreview.valid || parsedPreview.count === 0) {
      setError(parsedPreview.msg || "Provide a non-empty JSON array of objects.");
      return;
    }

    setSubmitting(true);
    try {
      const inputs = JSON.parse(rawJson) as Record<string, unknown>[];

      if (cronExpression.trim()) {
        const res = await fetch("/api/v1/schedules", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            workflow: workflowSlug,
            name,
            cronExpression: cronExpression.trim(),
            inputs,
            concurrency,
            notifications,
            isActive: true,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error?.message || "Failed to create schedule");
          return;
        }
        router.push("/schedules");
        return;
      }

      const res = await fetch("/api/v1/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workflow: workflowSlug, name, inputs, concurrency, notifications }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message || "Failed to launch Batch");
        if (Array.isArray(json.error?.details)) setDetails(json.error.details);
        return;
      }
      router.push(`/batches/${(json.data ?? json).batch.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid JSON input");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">New Batch (Multi-Task)</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          JSON-only batch execution: every object is validated against the workflow&apos;s <code className="font-mono">inputSchema</code> before queuing.
        </p>
      </div>

      <form onSubmit={submit} className="space-y-5 rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900">
        <div className="grid gap-4 md:grid-cols-2">
          <label className="block text-xs font-semibold uppercase text-gray-500">
            Batch Name
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-gray-200 bg-transparent px-3 py-2 text-sm font-normal normal-case dark:border-gray-800"
            />
          </label>
          <label className="block text-xs font-semibold uppercase text-gray-500">
            Workflow
            <select
              required
              value={workflowSlug}
              onChange={(e) => handleWorkflowChange(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-gray-200 bg-transparent px-3 py-2 text-sm font-normal normal-case dark:border-gray-800"
            >
              {workflows.map((w) => (
                <option key={w.id} value={w.slug} className="dark:bg-gray-900">
                  {w.name} ({w.stepCount} steps)
                </option>
              ))}
            </select>
          </label>
        </div>

        {activeWorkflow?.inputSchema && Object.keys(activeWorkflow.inputSchema).length > 0 && (
          <div className="rounded-xl border border-brand-500/20 bg-brand-500/5 p-3">
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-brand-500">
              Workflow Input Schema
            </div>
            <pre className="max-h-28 overflow-auto font-mono text-[11px] text-gray-600 dark:text-gray-300 custom-scrollbar">
              {JSON.stringify(activeWorkflow.inputSchema, null, 2)}
            </pre>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                JSON Array Input
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                  parsedPreview.valid
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "bg-rose-500/10 text-rose-500"
                }`}
              >
                {parsedPreview.valid ? `${parsedPreview.count} objects ready` : "Invalid JSON"}
              </span>
            </div>
            <label className="rounded-lg border border-gray-200 px-3 py-1 text-xs font-semibold hover:bg-gray-50 dark:border-gray-800 cursor-pointer">
              Import CSV → JSON
              <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
            </label>
          </div>
          <textarea
            rows={10}
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-gray-950 p-3 font-mono text-xs text-emerald-300 focus:border-brand-500 focus:outline-none dark:border-gray-800"
          />
          {!parsedPreview.valid && parsedPreview.msg && (
            <p className="text-xs text-rose-500">{parsedPreview.msg}</p>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="block text-xs font-semibold uppercase text-gray-500">
            Concurrency ({concurrency} parallel tasks)
            <input
              type="range"
              min={1}
              max={20}
              value={concurrency}
              onChange={(e) => setConcurrency(Number(e.target.value))}
              className="mt-2 block w-full accent-violet-600"
            />
          </label>
          <label className="block text-xs font-semibold uppercase text-gray-500">
            Optional Cron Schedule (UTC)
            <input
              placeholder="e.g. 0 */6 * * * (leave blank to run now)"
              value={cronExpression}
              onChange={(e) => setCronExpression(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-gray-200 bg-transparent px-3 py-2 font-mono text-xs font-normal normal-case dark:border-gray-800"
            />
          </label>
        </div>

        <div className="space-y-2 border-t border-gray-100 pt-4 dark:border-gray-800">
          <span className="block text-xs font-semibold uppercase text-gray-500">
            Event Notifications (Slack / Discord / Webhook)
          </span>
          <NotificationPicker
            mode="batch"
            value={notifications}
            onChange={setNotifications}
          />
        </div>

        {error && (
          <div className="space-y-1 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-500">
            <div className="font-semibold">{error}</div>
            {details.length > 0 && (
              <ul className="list-inside list-disc font-mono text-[11px]">
                {details.slice(0, 10).map((d, i) => (
                  <li key={i}>{d.path ? `${d.path}: ` : ""}{d.message}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || !parsedPreview.valid}
            className="rounded-xl bg-brand-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? "Launching..." : cronExpression.trim() ? "Create Scheduled Batch" : "Launch Batch"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function NewBatchPage() {
  return (
    <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
      <NewBatchInner />
    </Suspense>
  );
}
