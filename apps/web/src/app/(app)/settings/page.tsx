"use client";

import React, { useEffect, useState } from "react";

interface SecretRow {
  id: string;
  name: string;
  description: string;
}

interface ApiKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
}

export default function SettingsPage() {
  const [secrets, setSecrets] = useState<SecretRow[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyRow[]>([]);
  const [secretName, setSecretName] = useState("");
  const [secretValue, setSecretValue] = useState("");
  const [keyName, setKeyName] = useState("");
  const [keyScopes, setKeyScopes] = useState<string[]>(["run", "mcp"]);
  const [newRawKey, setNewRawKey] = useState<string | null>(null);

  const load = async () => {
    const [sRes, kRes] = await Promise.all([fetch("/api/v1/secrets"), fetch("/api/v1/api-keys")]);
    if (sRes.ok) {
      const sJson = await sRes.json();
      setSecrets((sJson.data ?? sJson).secrets || []);
    }
    if (kRes.ok) {
      const kJson = await kRes.json();
      setApiKeys((kJson.data ?? kJson).apiKeys || []);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const addSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/v1/secrets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: secretName, value: secretValue }),
    });
    if (res.ok) {
      setSecretName("");
      setSecretValue("");
      void load();
    }
  };

  const addApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/v1/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: keyName, scopes: keyScopes }),
    });
    if (res.ok) {
      const json = await res.json();
      const payload = json.data ?? json;
      setNewRawKey(payload.rawKey);
      setKeyName("");
      void load();
    }
  };

  const mcpHttpConfig = JSON.stringify(
    {
      mcpServers: {
        taskware: {
          url: "http://127.0.0.1:3002/mcp",
          headers: { Authorization: `Bearer ${newRawKey || "YOUR_TASKWARE_API_KEY"}` },
        },
      },
    },
    null,
    2
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings & MCP</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Manage AES-256-GCM encrypted secrets, hashed API keys, and AI agent MCP configuration.
        </p>
      </div>

      <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900">
        <h2 className="text-base font-semibold">API Keys & MCP</h2>
        <form onSubmit={addApiKey} className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <input
              required
              placeholder="Key name (e.g. Claude Desktop)"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              className="flex-1 rounded-xl border border-gray-200 bg-transparent px-3 py-2 text-sm dark:border-gray-800"
            />
            <button type="submit" disabled={keyScopes.length === 0} className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 cursor-pointer">
              Create Key
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
            <span className="font-semibold uppercase tracking-wider">Scopes:</span>
            {(["run", "mcp", "admin"] as const).map((sc) => (
              <label key={sc} className="flex cursor-pointer items-center gap-1.5 font-mono">
                <input
                  type="checkbox"
                  checked={keyScopes.includes(sc)}
                  onChange={(e) =>
                    setKeyScopes((prev) =>
                      e.target.checked ? [...prev, sc] : prev.filter((x) => x !== sc)
                    )
                  }
                  className="h-3.5 w-3.5 accent-violet-600"
                />
                <span>{sc}</span>
              </label>
            ))}
          </div>
        </form>

        {newRawKey && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 font-mono text-xs text-emerald-600 dark:text-emerald-400">
            Save this key now (it won&apos;t be shown again): <strong className="select-all">{newRawKey}</strong>
          </div>
        )}

        <div className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
          {apiKeys.map((k) => (
            <div key={k.id} className="flex items-center justify-between py-2.5">
              <div>
                <div className="flex items-center gap-2 font-medium">
                  <span>{k.name}</span>
                  {(k.scopes || []).map((sc) => (
                    <span
                      key={sc}
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        sc === "admin"
                          ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          : "bg-gray-100 text-gray-500 dark:bg-white/5 dark:text-gray-400"
                      }`}
                    >
                      {sc}
                    </span>
                  ))}
                </div>
                <div className="font-mono text-xs text-gray-500">{k.keyPrefix}…</div>
              </div>
              <button
                onClick={async () => {
                  await fetch(`/api/v1/api-keys/${k.id}`, { method: "DELETE" });
                  void load();
                }}
                className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-xs text-rose-500 cursor-pointer"
              >
                Revoke
              </button>
            </div>
          ))}
        </div>

        <div>
          <div className="mb-1 text-xs font-semibold uppercase text-gray-500">MCP Streamable HTTP Config</div>
          <pre className="overflow-x-auto rounded-xl bg-gray-950 p-4 font-mono text-xs text-gray-200">
            {mcpHttpConfig}
          </pre>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900">
        <h2 className="text-base font-semibold">Encrypted Secrets Vault</h2>
        <form onSubmit={addSecret} className="grid gap-2 md:grid-cols-3">
          <input
            required
            placeholder="SECRET_NAME"
            value={secretName}
            onChange={(e) => setSecretName(e.target.value)}
            className="rounded-xl border border-gray-200 bg-transparent px-3 py-2 font-mono text-sm dark:border-gray-800"
          />
          <input
            required
            type="password"
            placeholder="Secret value"
            value={secretValue}
            onChange={(e) => setSecretValue(e.target.value)}
            className="rounded-xl border border-gray-200 bg-transparent px-3 py-2 text-sm dark:border-gray-800"
          />
          <button type="submit" className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white cursor-pointer">
            Save Secret
          </button>
        </form>

        <div className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
          {secrets.map((s) => (
            <div key={s.id} className="flex items-center justify-between py-2.5">
              <div className="font-mono text-xs font-semibold">
                {s.name} <span className="text-gray-400">({`{{secrets.${s.name}}}`})</span>
              </div>
              <button
                onClick={async () => {
                  await fetch(`/api/v1/secrets/${s.id}`, { method: "DELETE" });
                  void load();
                }}
                className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-xs text-rose-500 cursor-pointer"
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
