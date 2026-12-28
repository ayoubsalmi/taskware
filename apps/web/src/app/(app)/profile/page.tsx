"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

interface ProfileData {
  id: string;
  email: string;
  displayName: string;
  role: string;
  passwordChangedAt: string | null;
}

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [profileMsg, setProfileMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwdMsg, setPwdMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [savingPwd, setSavingPwd] = useState(false);

  const [revoking, setRevoking] = useState(false);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/v1/profile");
      if (res.ok) {
        const json = await res.json();
        const u = (json.data ?? json).user as ProfileData;
        setProfile(u);
        setDisplayName(u.displayName);
        setEmail(u.email);
      }
    })();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setSavingProfile(true);
    try {
      const res = await fetch("/api/v1/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName, email }),
      });
      const json = await res.json();
      if (!res.ok) {
        setProfileMsg({ type: "err", text: json.error?.message || "Failed to update profile." });
        return;
      }
      setProfile((json.data ?? json).user);
      setProfileMsg({ type: "ok", text: "Profile updated." });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);
    if (newPassword !== confirmPassword) {
      setPwdMsg({ type: "err", text: "New passwords do not match." });
      return;
    }
    setSavingPwd(true);
    try {
      const res = await fetch("/api/v1/profile/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = await res.json();
      if (!res.ok) {
        setPwdMsg({ type: "err", text: json.error?.message || "Failed to change password." });
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setProfile((prev) =>
        prev ? { ...prev, passwordChangedAt: (json.data ?? json).passwordChangedAt } : prev
      );
      setPwdMsg({
        type: "ok",
        text: "Password updated. All other active sessions have been signed out.",
      });
    } finally {
      setSavingPwd(false);
    }
  };

  const handleLogoutAll = async () => {
    setRevoking(true);
    try {
      const res = await fetch("/api/v1/profile/logout-all", { method: "POST" });
      if (res.ok) {
        router.push("/login");
        router.refresh();
      }
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Profile</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Manage your admin account details, password, and active browser sessions.
        </p>
      </div>

      {/* Account Details */}
      <form
        onSubmit={handleSaveProfile}
        className="space-y-4 rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Account Details</h2>
          {profile && (
            <span className="rounded-md border border-brand-500/20 bg-brand-500/10 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-brand-600 dark:text-brand-400">
              {profile.role}
            </span>
          )}
        </div>

        <label className="block text-xs font-semibold uppercase text-gray-500">
          Display Name
          <input
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-gray-200 bg-transparent px-3.5 py-2 text-sm font-normal normal-case dark:border-gray-800"
          />
        </label>

        <label className="block text-xs font-semibold uppercase text-gray-500">
          Email Address
          <input
            required
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-gray-200 bg-transparent px-3.5 py-2 text-sm font-normal normal-case dark:border-gray-800"
          />
        </label>

        {profile?.passwordChangedAt && (
          <p className="text-xs text-gray-500">
            Last password change:{" "}
            <span className="font-mono">
              {new Date(profile.passwordChangedAt).toLocaleString()}
            </span>
          </p>
        )}

        {profileMsg && (
          <p
            className={`text-xs ${
              profileMsg.type === "ok"
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-500"
            }`}
          >
            {profileMsg.text}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50 cursor-pointer"
          >
            {savingProfile ? "Saving..." : "Save Profile"}
          </button>
        </div>
      </form>

      {/* Change Password */}
      <form
        onSubmit={handleChangePassword}
        className="space-y-4 rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900"
      >
        <div>
          <h2 className="text-base font-semibold">Change Password</h2>
          <p className="mt-0.5 text-xs text-gray-500">
            Minimum 12 characters. Changing your password signs out all other active sessions.
          </p>
        </div>

        <label className="block text-xs font-semibold uppercase text-gray-500">
          Current Password
          <input
            required
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-gray-200 bg-transparent px-3.5 py-2 text-sm font-normal normal-case dark:border-gray-800"
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-semibold uppercase text-gray-500">
            New Password
            <input
              required
              type="password"
              minLength={12}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-gray-200 bg-transparent px-3.5 py-2 text-sm font-normal normal-case dark:border-gray-800"
            />
          </label>
          <label className="block text-xs font-semibold uppercase text-gray-500">
            Confirm New Password
            <input
              required
              type="password"
              minLength={12}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-gray-200 bg-transparent px-3.5 py-2 text-sm font-normal normal-case dark:border-gray-800"
            />
          </label>
        </div>

        {pwdMsg && (
          <p
            className={`text-xs ${
              pwdMsg.type === "ok"
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-500"
            }`}
          >
            {pwdMsg.text}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingPwd}
            className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50 cursor-pointer"
          >
            {savingPwd ? "Updating..." : "Update Password"}
          </button>
        </div>
      </form>

      {/* Sessions */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900">
        <div>
          <h2 className="text-base font-semibold">Sessions &amp; Security</h2>
          <p className="mt-0.5 text-xs text-gray-500">
            Revoke all signed-in browser sessions across every device immediately.
          </p>
        </div>
        <button
          type="button"
          disabled={revoking}
          onClick={() => void handleLogoutAll()}
          className="rounded-xl border border-rose-500/40 px-4 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 disabled:opacity-50 cursor-pointer"
        >
          {revoking ? "Revoking..." : "Sign Out All Devices"}
        </button>
      </section>
    </div>
  );
}
