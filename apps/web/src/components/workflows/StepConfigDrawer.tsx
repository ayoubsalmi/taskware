"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { NodeIcon, type StepIconType } from "@/components/ui/WorkflowIcons";
import type { WorkflowStepDraft } from "./types";

interface StepConfigDrawerProps {
  open: boolean;
  workflowId: string;
  step: WorkflowStepDraft | null;
  isExisting: boolean;
  totalSteps: number;
  previousStepKeys: string[];
  onClose: () => void;
  onSave: (draft: WorkflowStepDraft) => void;
}

const ICON_OPTIONS: StepIconType[] = ["http", "ai", "webhook", "transform", "save", "custom"];

export function StepConfigDrawer({
  open,
  workflowId,
  step,
  isExisting,
  totalSteps,
  previousStepKeys,
  onClose,
  onSave,
}: StepConfigDrawerProps) {
  const [draft, setDraft] = useState<WorkflowStepDraft | null>(null);
  const [secretNames, setSecretNames] = useState<string[]>([]);
  const [newHeaderKey, setNewHeaderKey] = useState("");
  const [newHeaderVal, setNewHeaderVal] = useState("");
  const [error, setError] = useState("");
  const [testInputText, setTestInputText] = useState('{"item": "alpha"}');
  const [testResult, setTestResult] = useState<unknown>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    setDraft(
      step
        ? {
            ...step,
            headersTemplate: { ...step.headersTemplate },
            queryTemplate: { ...(step.queryTemplate ?? {}) },
          }
        : null
    );
    setError("");
    setTestResult(null);
  }, [step, open]);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      try {
        const res = await fetch("/api/v1/secrets");
        if (res.ok) {
          const data = await res.json();
          const list = (data.data ?? data).secrets || [];
          setSecretNames(list.map((s: { name: string }) => s.name));
        }
      } catch {
        // Ignore secret list fetch failures
      }
    })();
  }, [open]);

  if (!draft) return null;

  const parseRetryStatuses = (raw: string): number[] =>
    raw
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 100 && n <= 599);

  const handleTestStep = async (executeLive: boolean) => {
    setError("");
    setTesting(true);
    setTestResult(null);
    try {
      const sampleInput = JSON.parse(testInputText || "{}");
      const outputSchema = JSON.parse(draft.outputSchemaText || "{}");
      const res = await fetch(`/api/v1/workflows/${workflowId}/test-step`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sampleInput,
          executeLive,
          step: {
            stepKey: draft.stepKey,
            name: draft.name || draft.stepKey,
            orderIndex: draft.orderIndex,
            executorType: draft.executorType,
            instructions: draft.instructions,
            timeoutSeconds: draft.timeoutSeconds,
            isActive: draft.isActive,
            iconType: draft.iconType,
            request: {
              method: draft.method,
              url: draft.urlTemplate,
              query: draft.queryTemplate,
              headers: draft.headersTemplate,
              bodyMode: draft.mappingMode,
              body:
                draft.mappingMode === "template"
                  ? JSON.parse(draft.bodyTemplateText || "{}")
                  : null,
            },
            retryPolicy: {
              maxRetries: draft.maxRetries,
              backoffSeconds: draft.retryBackoffSec,
              retryOnStatuses: parseRetryStatuses(draft.retryOnStatusesText),
            },
            contract: {
              inputSchema: draft.inputSchema,
              outputSchema,
              outputExtractPath: draft.outputExtractPath.trim() || null,
            },
          },
        }),
      });
      const json = await res.json();
      setTestResult(json.data ?? json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test step failed.");
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!draft.name.trim() || !draft.stepKey.trim()) {
      setError("Name and step key are required.");
      return;
    }
    if (draft.executorType === "http" && !draft.urlTemplate.trim()) {
      setError("HTTP steps require a URL template.");
      return;
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(draft.stepKey)) {
      setError("Step key must contain only letters, numbers, - and _.");
      return;
    }
    if (draft.mappingMode === "template") {
      try {
        JSON.parse(draft.bodyTemplateText || "{}");
      } catch {
        setError("Body template must be valid JSON.");
        return;
      }
    }
    try {
      JSON.parse(draft.outputSchemaText || "{}");
    } catch {
      setError("Output schema must be valid JSON.");
      return;
    }
    onSave(draft);
  };

  const addHeader = (key: string, val: string) => {
    if (!key.trim()) return;
    setDraft((prev) =>
      prev
        ? { ...prev, headersTemplate: { ...prev.headersTemplate, [key.trim()]: val } }
        : prev
    );
    setNewHeaderKey("");
    setNewHeaderVal("");
  };

  const removeHeader = (key: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const copy = { ...prev.headersTemplate };
      delete copy[key];
      return { ...prev, headersTemplate: copy };
    });
  };

  return (
    <div
      className={`fixed inset-0 z-50 overflow-hidden transition-opacity duration-200 ${
        open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
      }`}
    >
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/50 backdrop-blur-xs"
        aria-hidden="true"
      />

      <div className="pointer-events-none absolute inset-y-0 right-0 flex max-w-full pl-10">
        <div
          className={`pointer-events-auto flex w-screen max-w-lg flex-col border-l border-gray-200 bg-white shadow-2xl transition-transform duration-200 dark:border-gray-800 dark:bg-gray-950 ${
            open ? "translate-x-0" : "translate-x-full"
          }`}
        >
          <form onSubmit={handleSubmit} className="flex h-full flex-col">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-gray-200 px-6 py-5 dark:border-gray-800">
              <div>
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                  {isExisting ? "Configure Step" : "Configure New Step"}
                </h2>
                <p className="mt-0.5 text-xs text-gray-500">
                  Define endpoint, retries, encrypted secret headers, and payload mapping.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="rounded-lg px-2 py-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 custom-scrollbar">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="sm:col-span-2">
                  <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    Step Name
                  </span>
                  <input
                    required
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    placeholder="e.g. Enrich Item"
                    className="w-full rounded-lg border border-gray-200 bg-transparent px-3.5 py-2 text-sm focus:border-brand-500 focus:outline-none dark:border-gray-800"
                  />
                </label>
                <label>
                  <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    Step Key
                  </span>
                  <input
                    required
                    value={draft.stepKey}
                    onChange={(e) => setDraft({ ...draft, stepKey: e.target.value })}
                    placeholder="enrich"
                    className="w-full rounded-lg border border-gray-200 bg-transparent px-3 py-2 font-mono text-sm focus:border-brand-500 focus:outline-none dark:border-gray-800"
                  />
                </label>
              </div>

              {/* Executor Type Toggle */}
              <div className="space-y-1.5">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  Executor Type
                </span>
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-gray-100 p-1 dark:bg-white/5">
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, executorType: "http" })}
                    className={`rounded-lg px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                      draft.executorType === "http"
                        ? "bg-white text-gray-900 shadow-xs dark:bg-brand-500 dark:text-white"
                        : "text-gray-500 dark:text-gray-400"
                    }`}
                  >
                    HTTP Action
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, executorType: "agent" })}
                    className={`rounded-lg px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                      draft.executorType === "agent"
                        ? "bg-white text-gray-900 shadow-xs dark:bg-brand-500 dark:text-white"
                        : "text-gray-500 dark:text-gray-400"
                    }`}
                  >
                    Agent Pull Step
                  </button>
                </div>
              </div>

              {draft.executorType === "agent" ? (
                <div className="space-y-2">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    Agent Instructions
                  </span>
                  <textarea
                    rows={4}
                    value={draft.instructions}
                    onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
                    placeholder="Describe what the AI agent or local runner should execute and return as JSON..."
                    className="w-full rounded-xl border border-gray-200 bg-transparent px-3.5 py-2.5 text-xs focus:border-brand-500 focus:outline-none dark:border-gray-800"
                  />
                  <p className="text-[11px] text-gray-500">
                    This step pauses in <code className="font-mono text-brand-500">WAITING_AGENT</code> so OpenClaw, OpenCode, or a local worker can claim it via <code className="font-mono">claim_next_step</code>.
                  </p>
                </div>
              ) : (
                <div>
                  <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    HTTP Method & URL Template
                  </span>
                  <div className="flex gap-2">
                    <select
                      value={draft.method}
                      onChange={(e) =>
                        setDraft({ ...draft, method: e.target.value as WorkflowStepDraft["method"] })
                      }
                      className="rounded-lg border border-gray-200 bg-transparent px-3 py-2 font-mono text-xs focus:border-brand-500 focus:outline-none dark:border-gray-800"
                    >
                      {["POST", "GET", "PUT", "PATCH", "DELETE"].map((m) => (
                        <option key={m} value={m} className="dark:bg-gray-900">
                          {m}
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      value={draft.urlTemplate}
                      onChange={(e) => setDraft({ ...draft, urlTemplate: e.target.value })}
                      placeholder="https://api.example.com/endpoint"
                      className="flex-1 rounded-lg border border-gray-200 bg-transparent px-3 py-2 font-mono text-xs focus:border-brand-500 focus:outline-none dark:border-gray-800"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-4 gap-2.5">
                <label>
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Order
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={totalSteps + 1}
                    value={draft.orderIndex}
                    onChange={(e) => setDraft({ ...draft, orderIndex: Number(e.target.value) || 1 })}
                    className="w-full rounded-lg border border-gray-200 bg-transparent px-2.5 py-2 text-xs dark:border-gray-800"
                  />
                </label>
                <label>
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Timeout (s)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={draft.timeoutSeconds}
                    onChange={(e) => setDraft({ ...draft, timeoutSeconds: Number(e.target.value) || 30 })}
                    className="w-full rounded-lg border border-gray-200 bg-transparent px-2.5 py-2 text-xs dark:border-gray-800"
                  />
                </label>
                <label>
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Retries
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={draft.maxRetries}
                    onChange={(e) => setDraft({ ...draft, maxRetries: Number(e.target.value) || 0 })}
                    className="w-full rounded-lg border border-gray-200 bg-transparent px-2.5 py-2 text-xs dark:border-gray-800"
                  />
                </label>
                <label>
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Backoff (s)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={300}
                    value={draft.retryBackoffSec}
                    onChange={(e) => setDraft({ ...draft, retryBackoffSec: Number(e.target.value) || 5 })}
                    className="w-full rounded-lg border border-gray-200 bg-transparent px-2.5 py-2 text-xs dark:border-gray-800"
                  />
                </label>
              </div>

              {/* Headers & Encrypted Secret Picker (HTTP only) */}
              {draft.executorType === "http" && (
              <div className="space-y-2 rounded-xl border border-gray-200 p-3.5 dark:border-gray-800">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    Headers & Secrets
                  </span>
                  <Link href="/settings" className="text-[11px] font-semibold text-brand-500 hover:underline">
                    Manage Secrets
                  </Link>
                </div>

                {secretNames.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {secretNames.map((sName) => (
                      <button
                        key={sName}
                        type="button"
                        onClick={() => addHeader("Authorization", `Bearer {{secrets.${sName}}}`)}
                        className="rounded-md border border-brand-500/30 bg-brand-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-brand-600 hover:bg-brand-500/20 dark:text-brand-400 cursor-pointer"
                      >
                        + Bearer {`{{secrets.${sName}}}`}
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-1.5">
                  {Object.entries(draft.headersTemplate).map(([k, v]) => (
                    <div key={k} className="flex items-center gap-2 text-xs">
                      <span className="shrink-0 rounded bg-gray-100 px-2 py-1 font-mono dark:bg-white/5">{k}</span>
                      <span className="min-w-0 flex-1 truncate font-mono text-gray-500">{v}</span>
                      <button
                        type="button"
                        onClick={() => removeHeader(k)}
                        className="text-rose-500 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex gap-1.5 pt-1">
                  <input
                    placeholder="Header-Name"
                    value={newHeaderKey}
                    onChange={(e) => setNewHeaderKey(e.target.value)}
                    className="w-1/3 rounded-lg border border-gray-200 bg-transparent px-2.5 py-1.5 font-mono text-xs dark:border-gray-800"
                  />
                  <input
                    placeholder="Value or {{secrets.KEY}}"
                    value={newHeaderVal}
                    onChange={(e) => setNewHeaderVal(e.target.value)}
                    className="flex-1 rounded-lg border border-gray-200 bg-transparent px-2.5 py-1.5 font-mono text-xs dark:border-gray-800"
                  />
                  <button
                    type="button"
                    onClick={() => addHeader(newHeaderKey, newHeaderVal)}
                    className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/5 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>
              )}

              {/* Retry On Statuses + Output Contract */}
              <div className="space-y-3 rounded-xl border border-gray-200 p-3.5 dark:border-gray-800">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  Contract &amp; Retry Rules
                </span>
                {draft.executorType === "http" && (
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      Retry On HTTP Statuses
                    </span>
                    <input
                      value={draft.retryOnStatusesText}
                      onChange={(e) => setDraft({ ...draft, retryOnStatusesText: e.target.value })}
                      placeholder="408,429,500,502,503,504"
                      className="w-full rounded-lg border border-gray-200 bg-transparent px-2.5 py-1.5 font-mono text-xs dark:border-gray-800"
                    />
                  </label>
                )}
                <label className="block">
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Output Extract Path (optional)
                  </span>
                  <input
                    value={draft.outputExtractPath}
                    onChange={(e) => setDraft({ ...draft, outputExtractPath: e.target.value })}
                    placeholder="e.g. data.result"
                    className="w-full rounded-lg border border-gray-200 bg-transparent px-2.5 py-1.5 font-mono text-xs dark:border-gray-800"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Output Schema (JSON Schema)
                  </span>
                  <textarea
                    rows={4}
                    value={draft.outputSchemaText}
                    onChange={(e) => setDraft({ ...draft, outputSchemaText: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 bg-gray-950 p-2.5 font-mono text-xs text-emerald-300 focus:border-brand-500 focus:outline-none dark:border-gray-800"
                  />
                </label>
              </div>

              {/* Inline Test Step */}
              <div className="space-y-2 rounded-xl border border-gray-200 p-3.5 dark:border-gray-800">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  Test Step
                </span>
                <textarea
                  rows={2}
                  value={testInputText}
                  onChange={(e) => setTestInputText(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-gray-950 p-2 font-mono text-xs text-indigo-300 dark:border-gray-800"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={testing}
                    onClick={() => void handleTestStep(false)}
                    className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50 dark:border-gray-800 dark:hover:bg-white/5 cursor-pointer"
                  >
                    {testing ? "Testing..." : "Dry-Run"}
                  </button>
                  {draft.executorType === "http" && (
                    <button
                      type="button"
                      disabled={testing}
                      onClick={() => void handleTestStep(true)}
                      className="rounded-lg bg-brand-500/15 px-3 py-1.5 text-xs font-semibold text-brand-600 hover:bg-brand-500/25 disabled:opacity-50 dark:text-brand-400 cursor-pointer"
                    >
                      Execute Live
                    </button>
                  )}
                </div>
                {testResult !== null && (
                  <pre className="max-h-40 overflow-auto rounded-lg bg-gray-950 p-2.5 font-mono text-[11px] text-gray-200 custom-scrollbar">
                    {JSON.stringify(testResult, null, 2)}
                  </pre>
                )}
              </div>

              {/* Payload Mapping */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    Payload Mapping Mode
                  </span>
                  <div className="flex gap-1 rounded-lg bg-gray-100 p-0.5 dark:bg-white/5">
                    {(["passthrough", "template"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDraft({ ...draft, mappingMode: m })}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                          draft.mappingMode === m
                            ? "bg-white text-gray-900 shadow-xs dark:bg-brand-500 dark:text-white"
                            : "text-gray-500 dark:text-gray-400"
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {draft.mappingMode === "template" ? (
                  <>
                    <div className="flex flex-wrap gap-1">
                      {["{{input.item}}", "{{prev}}", ...previousStepKeys.map((k) => `{{steps.${k}.output}}`)].map(
                        (chip) => (
                          <span
                            key={chip}
                            className="rounded bg-brand-500/10 px-1.5 py-0.5 font-mono text-[10px] text-brand-600 dark:text-brand-400"
                          >
                            {chip}
                          </span>
                        )
                      )}
                    </div>
                    <textarea
                      rows={6}
                      value={draft.bodyTemplateText}
                      onChange={(e) => setDraft({ ...draft, bodyTemplateText: e.target.value })}
                      className="w-full rounded-xl border border-gray-200 bg-gray-950 p-3 font-mono text-xs text-emerald-300 focus:border-brand-500 focus:outline-none dark:border-gray-800"
                    />
                  </>
                ) : (
                  <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500 dark:bg-white/[0.03] dark:text-gray-400">
                    Passes the previous step&apos;s JSON output (or initial process input on Step 1) directly as the request body.
                  </p>
                )}
              </div>

              {/* DAG Execution & Condition */}
              <div className="space-y-3 rounded-xl border border-gray-200 p-3.5 dark:border-gray-800">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  DAG Dependencies &amp; Condition
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, dependsOn: null })}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      draft.dependsOn === null
                        ? "border-brand-500 bg-brand-500/15 text-brand-600 dark:text-brand-300"
                        : "border-gray-200 text-gray-500 dark:border-gray-700"
                    }`}
                  >
                    Sequential
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, dependsOn: [] })}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      Array.isArray(draft.dependsOn) && draft.dependsOn.length === 0
                        ? "border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-300"
                        : "border-gray-200 text-gray-500 dark:border-gray-700"
                    }`}
                  >
                    Parallel Root
                  </button>
                  {previousStepKeys.map((pk) => {
                    const selected = Array.isArray(draft.dependsOn) && draft.dependsOn.includes(pk);
                    return (
                      <button
                        key={pk}
                        type="button"
                        onClick={() => {
                          const cur = Array.isArray(draft.dependsOn) ? draft.dependsOn : [];
                          const next = selected ? cur.filter((k) => k !== pk) : [...cur, pk];
                          setDraft({ ...draft, dependsOn: next });
                        }}
                        className={`rounded-lg border px-2 py-1 font-mono text-[10px] font-semibold cursor-pointer ${
                          selected
                            ? "border-brand-500 bg-brand-500/15 text-brand-600 dark:text-brand-300"
                            : "border-gray-200 text-gray-500 dark:border-gray-700"
                        }`}
                      >
                        ↳ {pk}
                      </button>
                    );
                  })}
                </div>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Run If Condition (optional)
                  </span>
                  <input
                    value={draft.runIf}
                    onChange={(e) => setDraft({ ...draft, runIf: e.target.value })}
                    placeholder="e.g. {{steps.agent_merge.output.score}} >= 80"
                    className="w-full rounded-lg border border-gray-200 bg-transparent px-2.5 py-1.5 font-mono text-xs dark:border-gray-800"
                  />
                </label>
              </div>

              {/* Icon Theme Picker */}
              <div>
                <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  Node Icon Theme
                </span>
                <div className="flex gap-2">
                  {ICON_OPTIONS.map((icon) => (
                    <button
                      key={icon}
                      type="button"
                      onClick={() => setDraft({ ...draft, iconType: icon })}
                      className={`flex h-9 w-9 items-center justify-center rounded-lg border transition cursor-pointer ${
                        draft.iconType === icon
                          ? "border-brand-500 bg-brand-50 text-brand-600 dark:border-brand-400 dark:bg-brand-500/15 dark:text-brand-400"
                          : "border-gray-200 text-gray-500 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/5"
                      }`}
                      title={icon}
                    >
                      <NodeIcon type={icon} className="h-4 w-4" />
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
                  {error}
                </p>
              )}
            </div>

            {/* Sticky Footer */}
            <div className="flex items-center justify-end gap-2.5 border-t border-gray-200 bg-gray-50/60 px-6 py-4 dark:border-gray-800 dark:bg-gray-900/50">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-transparent dark:text-gray-300 dark:hover:bg-white/5 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-600 cursor-pointer"
              >
                {isExisting ? "Save Changes" : "Add Step"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
