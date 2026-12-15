import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Calendar, Clock, Eye, Flame, Lock, Mic, Settings, Sparkles, TrendingUp, Trophy, Zap, Target,
} from "lucide-react";
import { useAuthStore, useSessionStore } from "@/store";
import { ChartCard } from "@/components/common/chart-card";
import { MetricCard } from "@/components/common/metric-card";
import { TrendArea, CHART_COLORS } from "@/components/common/charts";
import { fmtDate } from "@/lib/format";
import { buildProfileStats } from "@/lib/analytics";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const ICONS: Record<string, any> = { Flame, Zap, Eye, Mic, Sparkles, TrendingUp, Target, Trophy };

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "Profile · PresentIQ" },
      { name: "description", content: "Your private speaking journey: real milestones, practice stats, and badges earned from your sessions." },
    ],
  }),
  component: Profile,
});

function Profile() {
  const user = useAuthStore((s) => s.user);
  const sessions = useSessionStore((s) => s.sessions);
  const analytics = useSessionStore((s) => s.analytics);
  const progress = analytics?.progress ?? null;

  const stats = buildProfileStats(sessions, progress);
  const displayName = user?.full_name || "Presenter";
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() || "")
    .join("") || "P";
  const earnedBadges = stats.badges.filter((b) => b.earned);
  const history = progress?.score_history.map((h) => ({ name: h.label, score: h.score })) ?? [];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <section className="overflow-hidden rounded-3xl border bg-card/60 p-6 shadow-card backdrop-blur sm:p-8">
        <div className="flex flex-wrap items-center gap-5">
          <div className="grid h-20 w-20 place-items-center rounded-2xl [background-image:var(--gradient-violet)] text-2xl font-semibold text-primary-foreground shadow-glow">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{displayName}</h1>
            <p className="truncate text-sm text-muted-foreground">{user?.email}</p>
            <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Calendar className="h-3 w-3" /> Member since {user?.created_at ? fmtDate(user.created_at) : "—"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="glass">
              <Link to="/settings"><Settings className="h-4 w-4" /> Settings</Link>
            </Button>
            <Button asChild variant="hero">
              <Link to="/recorder"><Mic className="h-4 w-4" /> New session</Link>
            </Button>
          </div>
        </div>
      </section>

      <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <MetricCard label="Sessions" value={sessions.length} icon={Sparkles} gradient="primary" />
        <MetricCard
          label="Practice time"
          value={stats.totalSeconds < 60 ? stats.totalSeconds : Math.round(stats.totalSeconds / 6) / 10}
          suffix={stats.totalSeconds < 60 ? "s" : "min"}
          decimals={stats.totalSeconds < 60 ? 0 : 1}
          icon={Clock}
          gradient="indigo"
        />
        <MetricCard label="Avg score" value={stats.avg.overall ?? 0} suffix="/100" icon={TrendingUp} gradient="cyan" />
        <MetricCard label="Best score" value={stats.best} suffix="/100" icon={Trophy} gradient="success" />
        <MetricCard label="Current streak" value={stats.streak} suffix={stats.streak === 1 ? " day" : " days"} icon={Flame} gradient="warning" />
      </section>

      <section className="mt-6 grid gap-4 lg:grid-cols-2">
        <ChartCard title="Badges earned" description="Unlocked from real milestones in your session history">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {stats.badges.map((b) => {
              const Icon = ICONS[b.icon] ?? Sparkles;
              return (
                <div
                  key={b.id}
                  className={cn(
                    "relative grid place-items-center rounded-2xl border p-4 text-center transition",
                    b.earned ? "bg-background/40" : "border-dashed bg-background/20 opacity-55",
                  )}
                  title={b.description}
                >
                  <div
                    className={cn(
                      "grid h-12 w-12 place-items-center rounded-2xl",
                      b.earned
                        ? "[background-image:var(--gradient-primary)] text-primary-foreground shadow-glow"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {b.earned ? <Icon className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
                  </div>
                  <p className="mt-2 text-xs font-medium">{b.label}</p>
                  <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">{b.description}</p>
                </div>
              );
            })}
          </div>
        </ChartCard>

        <div className="space-y-4">
          <ChartCard
            title="Score history"
            description={`${sessions.length} session${sessions.length === 1 ? "" : "s"} · ${earnedBadges.length} of ${stats.badges.length} badges unlocked`}
          >
            {history.length >= 2 ? (
              <TrendArea data={history} dataKey="score" color={CHART_COLORS.primary} height={170} />
            ) : (
              <div className="grid h-[170px] place-items-center rounded-xl border border-dashed text-center text-xs text-muted-foreground">
                <div>
                  <p>Record a couple of sessions to see your score trajectory here.</p>
                  <Button asChild variant="glass" size="sm" className="mt-3">
                    <Link to="/recorder">Record a session</Link>
                  </Button>
                </div>
              </div>
            )}
          </ChartCard>

          <ChartCard title="Lifetime averages" description="Measured signals only">
            <div className="grid grid-cols-2 gap-3 text-sm">
              {[
                ["Eye contact", stats.avg.eyeContact, "%"],
                ["Speaking pace", stats.avg.wpm, " WPM"],
                ["Filler words", stats.avg.fillerWords, ""],
                ["Posture", stats.avg.postureScore, " pts"],
              ].map(([label, value, suffix]) => (
                <div key={label as string} className="rounded-xl border bg-background/40 px-3 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
                  <p className="mt-0.5 text-lg font-semibold tabular-nums">
                    {value === null || value === undefined ? "—" : `${value}${suffix}`}
                  </p>
                </div>
              ))}
            </div>
          </ChartCard>
        </div>
      </section>
    </div>
  );
}
