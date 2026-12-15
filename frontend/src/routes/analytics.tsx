import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { motion } from "framer-motion";
import {
  Activity, ArrowRight, BarChart3, CheckCircle2, Eye, Flame, Gauge,
  Mic, RefreshCw, ShieldCheck, Sparkles, Target, TrendingDown, TrendingUp, WifiOff,
} from "lucide-react";
import { useSessionStore, useAnalyticsStore } from "@/store";
import { ChartCard } from "@/components/common/chart-card";
import {
  TrendArea, Sparkline, ComparisonRadar, DonutChart, CHART_COLORS,
} from "@/components/common/charts";
import { StatusBadge } from "@/components/common/status-badge";
import { TrendPill } from "@/components/common/trend-pill";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { filterHistoryByDays, filterSessionsByDays } from "@/lib/analytics";
import { CATEGORY_LABEL, MODE_LABEL } from "@/constants";
import type { SessionMode } from "@/types";

export const Route = createFileRoute("/analytics")({
  head: () => ({
    meta: [
      { title: "Progress · PresentIQ" },
      { name: "description", content: "Track every presentation signal over time, compare against your baseline, and close recurring gaps." },
    ],
  }),
  component: AnalyticsPage,
});

const RANGES = [
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
  { id: "all", label: "All time", days: null },
] as const;

function AnalyticsPage() {
  const sessions = useSessionStore((s) => s.sessions);
  const analytics = useSessionStore((s) => s.analytics);
  const loading = useSessionStore((s) => s.loading);
  const error = useSessionStore((s) => s.error);
  const backendActive = useSessionStore((s) => s.backendActive);
  const refresh = useSessionStore((s) => s.refresh);
  const range = useAnalyticsStore((s) => s.range);
  const setRange = useAnalyticsStore((s) => s.setRange);

  const days = RANGES.find((r) => r.id === range)?.days ?? null;
  const progress = analytics?.progress;

  const scoreHistory = useMemo(() => {
    if (!progress) return [];
    return filterHistoryByDays(progress.score_history, days).map((h) => ({
      name: h.label,
      score: h.score,
    }));
  }, [progress, days]);

  const rangeSessions = useMemo(() => filterSessionsByDays(sessions, days), [sessions, days]);

  if (!progress && loading) {
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <RefreshCw className="h-5 w-5 animate-spin text-primary" />
      </div>
    );
  }

  if (!backendActive && error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <EmptyState
          icon={WifiOff}
          title="PresentIQ server is offline"
          description="Progress analytics are calculated from your private server-side session history."
          action={<Button variant="hero" onClick={() => refresh()}><RefreshCw className="h-4 w-4" /> Retry</Button>}
        />
      </div>
    );
  }

  if (!sessions.length || !progress || progress.sessions_analyzed === 0) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <header>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Progress</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Your improvement over time</h1>
        </header>
        <div className="mt-8">
          <EmptyState
            icon={BarChart3}
            title="No progress data yet"
            description="Analyse your first session to set a baseline. Every future session will be compared against it metric by metric."
            action={<Button asChild variant="hero"><Link to="/recorder"><Mic className="h-4 w-4" /> Record a session</Link></Button>}
          />
        </div>
      </div>
    );
  }

  const overall = progress.overall;
  const historyAll = progress.score_history;
  const metricForRadar = progress.metrics.map((m) => ({
    metric: m.label.split(" ")[0],
    baseline: Math.round(m.score_first),
    latest: Math.round(m.score_current),
  }));
  // For radar, use only the six highest-weight / core metrics if more than 6 exist
  const radarData = metricForRadar.slice(0, 6);

  const modeCounts = sessions.reduce<Record<string, number>>((acc, s) => {
    acc[s.mode] = (acc[s.mode] ?? 0) + 1;
    return acc;
  }, {});
  const modeColors: Record<SessionMode, string> = {
    interview: CHART_COLORS.primary,
    technical: CHART_COLORS.indigo,
    presentation: CHART_COLORS.violet,
    elevator: CHART_COLORS.cyan,
    roleplay: CHART_COLORS.success,
  };
  const donut = (Object.keys(modeCounts) as SessionMode[]).map((mode) => ({
    name: MODE_LABEL[mode],
    value: modeCounts[mode],
    color: modeColors[mode],
  }));

  const improvingCount = progress.metrics.filter((m) => m.direction === "improving").length;
  const decliningCount = progress.metrics.filter((m) => m.direction === "declining").length;

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      {error && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[color:var(--warning)]/30 bg-[color:var(--warning)]/10 px-4 py-3 text-xs text-[color:var(--warning)]">
          <span>{error}</span>
          <Button variant="glass" size="sm" onClick={() => refresh()}><RefreshCw className="h-3.5 w-3.5" /> Retry</Button>
        </div>
      )}

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Progress</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">How much you have improved</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Baseline → latest comparison across {progress.sessions_analyzed} analysed session{progress.sessions_analyzed > 1 ? "s" : ""}.
          </p>
        </div>
        <div className="glass flex rounded-xl p-1">
          {RANGES.map((r) => (
            <button
              key={r.id}
              onClick={() => setRange(r.id)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-medium transition",
                range === r.id ? "bg-primary text-primary-foreground shadow-glow" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
      </header>

      {/* Improvement hero */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="mt-6 overflow-hidden rounded-3xl border bg-card/60 p-6 shadow-card backdrop-blur"
      >
        <div className="grid gap-6 lg:grid-cols-[1.4fr_2fr] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Overall delivery score</p>
              {progress.has_enough_data && (
                <TrendPill
                  direction={overall.direction === "improving" ? "improved" : overall.direction === "declining" ? "declined" : "stable"}
                  text={
                    overall.change === 0
                      ? "Steady"
                      : `${overall.change > 0 ? "+" : ""}${overall.change} pts (${overall.change_pct > 0 ? "+" : ""}${overall.change_pct}%)`
                  }
                />
              )}
            </div>
            <div className="mt-3 flex items-end gap-3">
              <span className="text-5xl font-semibold tabular-nums tracking-tight">{overall.latest}</span>
              <span className="mb-1.5 text-sm text-muted-foreground">
                from {overall.first} at baseline
              </span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{progress.summary}</p>
            {!progress.has_enough_data && (
              <div className="mt-4 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-xs text-muted-foreground">
                This is your baseline. Record one more session to unlock session-over-session deltas, trend lines and recurring-gap detection.
                <Button asChild variant="hero" size="sm" className="mt-3">
                  <Link to="/recorder"><Mic className="h-3.5 w-3.5" /> Record second session</Link>
                </Button>
              </div>
            )}
            {progress.has_enough_data && (
              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-full border bg-background/40 px-3 py-1">
                  <TrendingUp className="h-3.5 w-3.5 text-[color:var(--success)]" /> {improvingCount} signals improving
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border bg-background/40 px-3 py-1">
                  <TrendingDown className="h-3.5 w-3.5 text-destructive" /> {decliningCount} declining
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border bg-background/40 px-3 py-1">
                  <Sparkles className="h-3.5 w-3.5 text-primary" /> Best {overall.best} · Avg {overall.average}
                </span>
              </div>
            )}
          </div>

          <ChartCard className="border-0 bg-transparent p-0 shadow-none backdrop-blur-none" title="Score trajectory" description={`${rangeSessions.length} session${rangeSessions.length === 1 ? "" : "s"} in selected range`}>
            {scoreHistory.length >= 2 ? (
              <TrendArea data={scoreHistory} dataKey="score" color={CHART_COLORS.primary} height={200} />
            ) : (
              <div className="grid h-[200px] place-items-center rounded-xl border border-dashed text-center text-xs text-muted-foreground">
                <div>
                  <p>Not enough sessions in this range to draw a trend.</p>
                  <button className="mt-1 text-primary hover:underline" onClick={() => setRange("all")}>Show all time</button>
                </div>
              </div>
            )}
          </ChartCard>
        </div>
      </motion.section>

      {/* Category cards + radar */}
      <section className="mt-6 grid gap-4 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-1">
          {Object.values(progress.categories).map((cat) => (
            <div key={cat.key} className="rounded-2xl border bg-card/60 p-4 shadow-card backdrop-blur">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    {CATEGORY_LABEL[cat.key] || cat.label}
                  </p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">
                    {cat.current === null ? "—" : Math.round(cat.current)}
                    <span className="text-xs text-muted-foreground">/100</span>
                  </p>
                </div>
                {cat.current !== null && cat.first !== null && (
                  <TrendPill
                    direction={cat.direction === "improving" ? "improved" : cat.direction === "declining" ? "declined" : "stable"}
                    text={cat.change === 0 ? "Steady" : `${cat.change > 0 ? "+" : ""}${cat.change} pts`}
                  />
                )}
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted/60">
                <div
                  className="h-full rounded-full [background-image:var(--gradient-primary)]"
                  style={{ width: `${cat.current ?? 0}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Baseline {cat.first ?? "—"} → now {cat.current ?? "—"} · average {cat.average ?? "—"}
              </p>
            </div>
          ))}
        </div>
        <ChartCard
          title="Baseline vs latest"
          description="Each category score normalised to 0–100"
          className="lg:col-span-2"
        >
          {radarData.length >= 3 ? (
            <ComparisonRadar data={radarData} />
          ) : (
            <p className="py-12 text-center text-sm text-muted-foreground">Not enough measured signals for a radar chart yet.</p>
          )}
        </ChartCard>
      </section>

      {/* Per-metric progress */}
      <section className="mt-8">
        <div className="mb-3">
          <h2 className="text-lg font-semibold tracking-tight">Signal-by-signal improvement</h2>
          <p className="text-xs text-muted-foreground">
            Trend direction is computed from each signal's 0–100 score, so lower-is-better metrics (fillers, restlessness) turn green when they drop.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {progress.metrics.map((metric) => {
            const filtered = filterHistoryByDays(metric.history, days).map((h) => ({
              name: h.label,
              score: h.score,
              value: h.value,
            }));
            const chartData = filtered.length ? filtered : metric.history.map((h) => ({ name: h.label, score: h.score, value: h.value }));
            return (
              <motion.div
                key={metric.metric}
                initial={{ opacity: 0, y: 8 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                className="rounded-2xl border bg-card/60 p-4 shadow-card backdrop-blur"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{metric.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Latest <span className="font-medium text-foreground">{metric.current_display}</span> · target {metric.target}
                    </p>
                  </div>
                  <StatusBadge status={metric.status} />
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">
                    {metric.first_display} → <span className="font-medium text-foreground">{metric.current_display}</span>
                  </span>
                  {metric.direction !== "stable" ? (
                    <TrendPill
                      direction={metric.direction === "improving" ? "improved" : "declined"}
                      text={`${metric.score_change > 0 ? "+" : ""}${metric.score_change} pts`}
                    />
                  ) : (
                    <TrendPill direction="stable" text="Stable" />
                  )}
                </div>

                <div className="mt-2">
                  <Sparkline data={chartData} dataKey="score" color={CHART_COLORS.primary} height={52} />
                </div>
                <div className="flex justify-between text-[10px] text-muted-foreground">
                  <span>Best {Math.round(metric.best)}{metric.unit === "%" ? "%" : metric.metric === "average_wpm" ? " WPM" : ""}</span>
                  <span>Avg score {Math.round(metric.score_average)}/100</span>
                  <span>{metric.data_points} data point{metric.data_points === 1 ? "" : "s"}</span>
                </div>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* Recurring gaps + strengths */}
      <section className="mt-6 grid gap-4 lg:grid-cols-3">
        <ChartCard
          title="Recurring gaps to close"
          description="Weaknesses flagged repeatedly in your recent sessions"
          className="lg:col-span-2"
        >
          {progress.recurring_gaps.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {progress.recurring_gaps.map((gap) => (
                <div key={gap.metric} className="rounded-xl border bg-background/40 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold">{gap.label}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Flagged in {gap.count} of last {gap.sessions_considered} sessions · latest score {Math.round(gap.latest_score)}/100
                      </p>
                    </div>
                    <StatusBadge status={gap.latest_status} />
                  </div>
                  {gap.fix && <p className="mt-2 text-xs"><span className="font-semibold text-primary">Adjustment:</span> {gap.fix}</p>}
                  {gap.drill && <p className="mt-1 text-xs text-muted-foreground"><span className="font-semibold text-foreground">Drill:</span> {gap.drill}</p>}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-[color:var(--success)]/30 bg-[color:var(--success)]/5 p-4 text-sm">
              <CheckCircle2 className="h-4 w-4 text-[color:var(--success)]" />
              No recurring weaknesses — keep your current routine going.
            </div>
          )}
        </ChartCard>

        <div className="space-y-4">
          <ChartCard title="Consistent strengths" description="Signals that are reliably strong">
            {progress.strengths.length ? (
              <ul className="space-y-2 text-sm">
                {progress.strengths.map((s) => (
                  <li key={s.metric} className="flex items-center justify-between rounded-lg bg-accent/40 px-3 py-2">
                    <span>{s.label}</span>
                    <span className="text-xs text-muted-foreground">{s.count} session{s.count === 1 ? "" : "s"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Strong signals will appear here once a metric reaches the strength band (85+).</p>
            )}
          </ChartCard>
          <ChartCard title="Practice mix" description="Sessions by mode">
            {donut.length ? <DonutChart data={donut} height={200} /> : null}
          </ChartCard>
        </div>
      </section>

      <div className="mt-6 flex justify-center">
        <Button asChild variant="glass">
          <Link to="/reports">View periodic reports <ArrowRight className="h-4 w-4" /></Link>
        </Button>
      </div>
    </div>
  );
}
