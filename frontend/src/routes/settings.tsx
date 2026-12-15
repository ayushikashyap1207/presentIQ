import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import {
  Bell, CheckCircle2, Download, KeyRound, Lock, LogOut, Palette, ShieldCheck, Trash2, User,
} from "lucide-react";
import { ChartCard } from "@/components/common/chart-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAuthStore, useThemeStore } from "@/store";
import { exportMyData } from "@/lib/api";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings · PresentIQ" },
      { name: "description", content: "Manage your account, password, privacy, and data export." },
    ],
  }),
  component: Settings,
});

function Settings() {
  const navigate = useNavigate();
  const { theme, toggle } = useThemeStore();
  const user = useAuthStore((s) => s.user);
  const updateProfile = useAuthStore((s) => s.updateProfile);
  const deleteAccount = useAuthStore((s) => s.deleteAccount);
  const logout = useAuthStore((s) => s.logout);

  const [name, setName] = useState(user?.full_name || "");
  const [nameLoading, setNameLoading] = useState(false);
  const [nameMsg, setNameMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwLoading, setPwLoading] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  const [showDelete, setShowDelete] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setNameMsg(null);
    setNameLoading(true);
    try {
      await updateProfile({ full_name: name.trim() });
      setNameMsg({ type: "ok", text: "Profile updated." });
    } catch (err: any) {
      setNameMsg({ type: "err", text: err?.message || "Could not update profile." });
    } finally {
      setNameLoading(false);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 8) {
      setPwMsg({ type: "err", text: "Password must be at least 8 characters." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ type: "err", text: "Passwords do not match." });
      return;
    }
    setPwLoading(true);
    try {
      await updateProfile({ password: newPassword });
      setNewPassword("");
      setConfirmPassword("");
      setPwMsg({ type: "ok", text: "Password changed." });
    } catch (err: any) {
      setPwMsg({ type: "err", text: err?.message || "Could not change password." });
    } finally {
      setPwLoading(false);
    }
  };

  const downloadData = async () => {
    setExporting(true);
    setExportMsg(null);
    try {
      const data = await exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `presentiq-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setExportMsg("Export downloaded.");
    } catch (err: any) {
      setExportMsg(err?.message || "Could not export your data.");
    } finally {
      setExporting(false);
    }
  };

  const confirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);
    setDeleteLoading(true);
    try {
      await deleteAccount(deletePassword);
      navigate({ to: "/" });
    } catch (err: any) {
      setDeleteError(err?.message || "Could not delete account. Check your password.");
      setDeleteLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8">
      <header>
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Settings</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">Account & preferences</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Signed in as <span className="font-medium text-foreground">{user?.email}</span>
        </p>
      </header>

      <div className="mt-6 space-y-4">
        <ChartCard title={<span className="flex items-center gap-2"><Palette className="h-4 w-4" /> Appearance</span>}>
          <Row label="Dark mode" description="Easier on the eyes for long sessions.">
            <Switch checked={theme === "dark"} onCheckedChange={toggle} />
          </Row>
        </ChartCard>

        <ChartCard title={<span className="flex items-center gap-2"><User className="h-4 w-4" /> Profile</span>}>
          <form onSubmit={saveName} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div>
              <Label htmlFor="name" className="text-xs text-muted-foreground">Full name</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5" placeholder="Your name" />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground">Email (account key)</Label>
              <Input value={user?.email || ""} readOnly className="mt-1.5 opacity-70" />
            </div>
            <Button type="submit" variant="hero" disabled={nameLoading || !name.trim()}>
              {nameLoading ? "Saving…" : "Save"}
            </Button>
          </form>
          {nameMsg && (
            <p className={`mt-3 text-xs ${nameMsg.type === "ok" ? "text-[color:var(--success)]" : "text-destructive"}`}>
              {nameMsg.text}
            </p>
          )}
        </ChartCard>

        <ChartCard title={<span className="flex items-center gap-2"><KeyRound className="h-4 w-4" /> Password</span>}>
          <form onSubmit={changePassword} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="new-password" className="text-xs text-muted-foreground">New password</Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1.5"
                  placeholder="At least 8 characters"
                />
              </div>
              <div>
                <Label htmlFor="confirm-password" className="text-xs text-muted-foreground">Confirm new password</Label>
                <Input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1.5"
                  placeholder="Repeat new password"
                />
              </div>
            </div>
            {pwMsg && (
              <p className={`text-xs ${pwMsg.type === "ok" ? "text-[color:var(--success)]" : "text-destructive"}`}>
                {pwMsg.text}
              </p>
            )}
            <Button type="submit" variant="glass" disabled={pwLoading || !newPassword}>
              {pwLoading ? "Updating…" : "Change password"}
            </Button>
          </form>
        </ChartCard>

        <ChartCard title={<span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Privacy & your data</span>}>
          <div className="space-y-3 text-sm">
            <p className="text-xs leading-relaxed text-muted-foreground">
              Every recording, transcript, metric, and report is tied to your user ID and protected by a signed JWT.
              Other accounts cannot list, read, analyse, export, or delete your sessions. Passwords are stored as bcrypt hashes.
            </p>
            <div className="rounded-xl border bg-background/40 p-3.5">
              <p className="text-xs font-semibold">Export my data</p>
              <p className="mt-1 text-xs text-muted-foreground">Download a JSON file with your profile, all sessions, metrics, analyses, and feedback.</p>
              <Button variant="glass" size="sm" className="mt-3" onClick={downloadData} disabled={exporting}>
                <Download className="h-3.5 w-3.5" /> {exporting ? "Preparing export…" : "Download my data"}
              </Button>
              {exportMsg && <p className="mt-2 text-xs text-muted-foreground">{exportMsg}</p>}
            </div>
          </div>
        </ChartCard>

        <ChartCard title={<span className="flex items-center gap-2"><Lock className="h-4 w-4" /> Session</span>}>
          <Row label="Sign out on this device" description="Your local token is removed immediately.">
            <Button
              variant="glass"
              size="sm"
              onClick={() => {
                logout();
                navigate({ to: "/" });
              }}
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </Button>
          </Row>
        </ChartCard>

        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5">
          <div className="flex items-start gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-destructive/20 text-destructive">
              <Trash2 className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-destructive">Delete account</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Permanently delete your account, every session, recording, analysis, and report. This cannot be undone.
              </p>
              {!showDelete ? (
                <Button variant="danger" size="sm" className="mt-3" onClick={() => setShowDelete(true)}>
                  Delete my account
                </Button>
              ) : (
                <form onSubmit={confirmDelete} className="mt-3 space-y-2">
                  <Label htmlFor="delete-password" className="text-xs text-muted-foreground">
                    Confirm your password to permanently delete everything
                  </Label>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      id="delete-password"
                      type="password"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      placeholder="Your password"
                      className="max-w-xs"
                      required
                    />
                    <Button type="submit" variant="danger" disabled={deleteLoading || !deletePassword}>
                      {deleteLoading ? "Deleting…" : "Confirm deletion"}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => { setShowDelete(false); setDeletePassword(""); setDeleteError(null); }}>
                      Cancel
                    </Button>
                  </div>
                  {deleteError && <p className="text-xs text-destructive">{deleteError}</p>}
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b py-3 last:border-0">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}
