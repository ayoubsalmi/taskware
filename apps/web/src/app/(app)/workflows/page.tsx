"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { ToastContainer, type ToastItem } from "@/components/ui/ToastContainer";
import { WorkflowIcon } from "@/components/ui/WorkflowIcons";
import { ExportWorkflowModal } from "@/components/workflows/ExportWorkflowModal";
import type { WorkflowSummary } from "@/components/workflows/types";

const PAGE_SIZE = 8;

export default function WorkflowsPage() {
  const router = useRouter();
  const [items, setItems] = useState<WorkflowSummary[]>([]);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [exportWf, setExportWf] = useState<WorkflowSummary | null>(null);
  const [yamlOpen, setYamlOpen] = useState(false);
  const [yamlText, setYamlText] = useState("");
  const [yamlError, setYamlError] = useState("");
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = (message: string, type: ToastItem["type"] = "success") => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3000);
  };

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/workflows");
      if (res.ok) {
        const json = await res.json();
        const payload = json.data ?? json;
        setItems(payload.workflows || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const finalSlug =
      slug.trim() ||
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
    const res = await fetch("/api/v1/workflows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        slug: finalSlug,
        description: description.trim(),
        steps: [
          {
            stepKey: "step_1",
            name: "First HTTP Step",
            method: "POST",
            urlTemplate: "https://httpbin.org/post",
            mappingMode: "passthrough",
            timeoutSeconds: 30,
            maxRetries: 2,
            retryBackoffSec: 5,
            iconType: "http",
          },
        ],
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message || json.error || "Failed to create workflow");
      return;
    }
    const wf = json.data?.workflow ?? json.workflow;
    setCreateOpen(false);
    router.push(`/workflows/${wf.id}`);
  };

  const handleDelete = async (e: React.MouseEvent, wf: WorkflowSummary) => {
    e.stopPropagation();
    if (!confirm(`Delete workflow "${wf.name}"?`)) return;
    const res = await fetch(`/api/v1/workflows/${wf.id}`, { method: "DELETE" });
    if (res.ok) {
      setItems((prev) => prev.filter((item) => item.id !== wf.id));
      toast(`Deleted "${wf.name}"`, "info");
    } else {
      toast("Failed to delete workflow", "error");
    }
  };

  const filtered = items.filter(
    (w) =>
      w.name.toLowerCase().includes(query.toLowerCase()) ||
      w.slug.toLowerCase().includes(query.toLowerCase())
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const start = (page - 1) * PAGE_SIZE;
  const paginated = filtered.slice(start, start + PAGE_SIZE);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Workflows Management</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Design, reorder, and export reusable HTTP pipelines for Composites, REST, and MCP.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setYamlError("");
              setYamlOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 transition hover:bg-gray-50 dark:border-gray-800 dark:bg-white/5 dark:text-white dark:hover:bg-white/10 cursor-pointer"
          >
            Import YAML
          </button>
          <Link
            href="/batches/new"
            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 transition hover:bg-gray-50 dark:border-gray-800 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
          >
            Run Batch
          </Link>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-600 cursor-pointer"
          >
            + Create New Workflow
          </button>
        </div>
      </div>

      <div className="flex justify-end">
        <input
          type="text"
          placeholder="Search workflows..."
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
          className="w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm focus:border-brand-500 focus:outline-none sm:w-72 dark:border-gray-800 dark:bg-white/[0.03]"
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.02]">
        <div className="table-wrapper">
          <table className="text-left text-sm text-gray-500 dark:text-gray-400">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-bold uppercase tracking-wider text-gray-400 dark:border-gray-800 dark:bg-gray-900">
              <tr>
                <th className="px-6 py-4">Slug</th>
                <th className="px-6 py-4">Workflow Name</th>
                <th className="px-6 py-4">Steps</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Created</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800/80">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-gray-400">
                    Loading workflows...
                  </td>
                </tr>
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-gray-400">
                    No workflows found. Click &ldquo;Create New Workflow&rdquo; to get started.
                  </td>
                </tr>
              ) : (
                paginated.map((w) => (
                  <tr
                    key={w.id}
                    onClick={() => router.push(`/workflows/${w.id}`)}
                    className="group cursor-pointer transition hover:bg-gray-50/70 dark:hover:bg-white/[0.02]"
                  >
                    <td className="px-6 py-4 font-mono text-xs text-gray-400 group-hover:text-brand-500">
                      {w.slug}
                    </td>
                    <td className="px-6 py-4 font-bold text-gray-900 dark:text-white">
                      <div className="flex items-center gap-3">
                        <span className="text-brand-500 dark:text-brand-400">
                          <WorkflowIcon name={w.name} className="h-5 w-5" />
                        </span>
                        <span className="group-hover:text-brand-500">{w.name}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center rounded-md border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-semibold text-gray-700 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                        {w.stepCount} steps
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                          w.isActive
                            ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : "border-gray-500/20 bg-gray-500/10 text-gray-500"
                        }`}
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                        {w.isActive ? "ACTIVE" : "INACTIVE"}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-xs text-gray-400">
                      {w.createdAt ? new Date(w.createdAt).toLocaleDateString() : "—"}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExportWf(w);
                          }}
                          className="rounded-lg border border-brand-500/30 bg-brand-500/10 px-2.5 py-1.5 text-xs font-semibold text-brand-600 transition hover:bg-brand-500/20 dark:text-brand-400 cursor-pointer"
                        >
                          API / MCP
                        </button>
                        <button
                          type="button"
                          onClick={(e) => void handleDelete(e, w)}
                          className="rounded-lg p-1.5 text-gray-400 transition hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                          title="Delete workflow"
                          aria-label={`Delete ${w.name}`}
                        >
                          <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-gray-200 px-6 py-3.5 text-xs font-semibold uppercase tracking-wider text-gray-400 dark:border-gray-800">
          <span>
            Showing {filtered.length > 0 ? start + 1 : 0}-{Math.min(start + PAGE_SIZE, filtered.length)} of {filtered.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-gray-200 px-2.5 py-1 disabled:opacity-30 dark:border-gray-800 cursor-pointer"
            >
              &lt;
            </button>
            <span className="px-2">{page}/{totalPages}</span>
            <button
              type="button"
              disabled={page === totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-gray-200 px-2.5 py-1 disabled:opacity-30 dark:border-gray-800 cursor-pointer"
            >
              &gt;
            </button>
          </div>
        </div>
      </div>

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title="Create New Workflow">
        <form onSubmit={create} className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-400">
              Workflow Name
            </span>
            <input
              required
              placeholder="e.g. Lead Enrichment Pipeline"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slug) {
                  setSlug(
                    e.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, "-")
                      .replace(/^-|-$/g, "")
                  );
                }
              }}
              className="w-full rounded-lg border border-gray-200 bg-transparent px-3.5 py-2.5 text-sm focus:border-brand-500 focus:outline-none dark:border-gray-800"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-400">
              Slug (REST & MCP)
            </span>
            <input
              required
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              className="w-full rounded-lg border border-gray-200 bg-transparent px-3.5 py-2.5 font-mono text-sm focus:border-brand-500 focus:outline-none dark:border-gray-800"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-400">
              Description
            </span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-gray-200 bg-transparent px-3.5 py-2 text-sm focus:border-brand-500 focus:outline-none dark:border-gray-800"
            />
          </label>
          {error && <p className="text-xs text-rose-500">{error}</p>}
          <div className="flex justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-800">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold dark:border-gray-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 cursor-pointer"
            >
              Create Workflow
            </button>
          </div>
        </form>
      </ModalDialog>

      <ExportWorkflowModal
        open={exportWf !== null}
        onClose={() => setExportWf(null)}
        workflow={exportWf}
      />

      <ModalDialog open={yamlOpen} onClose={() => setYamlOpen(false)} title="Import Workflow YAML" maxWidthClass="max-w-2xl">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setYamlError("");
            const res = await fetch("/api/v1/workflows/import-yaml", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ yaml: yamlText, upsert: true }),
            });
            const json = await res.json();
            if (!res.ok) {
              setYamlError(json.error?.message || "Invalid YAML");
              return;
            }
            const wf = (json.data ?? json).workflow;
            setYamlOpen(false);
            router.push(`/workflows/${wf.id}`);
          }}
          className="space-y-4"
        >
          <textarea
            required
            rows={14}
            placeholder="Paste a Taskware DAG workflow YAML definition..."
            value={yamlText}
            onChange={(e) => setYamlText(e.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-gray-950 p-3.5 font-mono text-xs text-emerald-300 dark:border-gray-800"
          />
          {yamlError && <p className="text-xs text-rose-500">{yamlError}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setYamlOpen(false)}
              className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-semibold dark:border-gray-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer"
            >
              Import &amp; Open
            </button>
          </div>
        </form>
      </ModalDialog>

      <ToastContainer toasts={toasts} />
    </div>
  );
}
