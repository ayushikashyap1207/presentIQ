import { createFileRoute, Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import {
  Activity, ArrowRight, BarChart3, CalendarDays, CheckCircle2, Clock,
  Eye, Gauge, Mic, RefreshCw, ShieldCheck, Sparkles, Target, TrendingUp, Users, WifiOff,
} from "lucide-react";
import { useAuthStore, useSessionStore } from "@/store";
import { Button } from "@/components/ui/button";
import { MetricCard } from "@/components/common/metric-card";
import { ChartCard } from "@/components/common/chart-card";
import { TrendArea, CHART_COLORS } from "@/components/common/charts";
import { SessionCard } from "@/components/common/session-card";
import { GapCard, GapScoreBar } from "@/components/common/gap-card";
import { StatusBadge } from "@/components/common/status-badge";
import { TrendPill } from "@/components/common/trend-pill";
import { EmptyState } from "@/components/common/empty-state";
import { CircularProgress } from "@/components/common/circular-progress";
import { avgMetrics, fmtHours, latestSession } from "@/lib/analytics";
import { CATEGORY_LABEL } from "@/constants";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard · PresentIQ" },
      { name: "description", content: "See your priority presentation fixes, metric gaps, and improvement over time." },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const user = useAuthStore((s) => s.user);
  const sessions = useSessionStore((s) => s.sessions);
  const analytics = useSessionStore((s) => s.analytics);
  const loading = useSessionStore((s) => s.loading);
  const initialized = useSessionStore((s) => s.initialized);
  const error = useSessionStore((s) => s.error);
  const backendActive = useSessionStore((s) => s.backendActive);
  const refresh = useSessionStore((s) => s.refresh);

  const latest = latestSession(sessions);
  const progress = analytics?.progress;
  const avg = avgMetrics(sessions);
  const firstName = (user?.full_name || user?.email || "there").split(/[ @]/)[0];

  if (!initialized || (loading && sessions.length === 0)) {
    return <DashboardLoading />;
  }

  if (!backendActive && error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <EmptyState
          icon={WifiOff}
          title="PresentIQ server is offline"
          description="Your private reports load from the local API. Start the backend (FastAPI on port 8000) and retry — nothing is shown from fake or shared data."
          action={
            <Button variant="hero" onClick={() => refresh()}>
              <RefreshCw className="h-4 w-4" /> Retry connection
            </Button>
          }
        />
      </div>
    );
  }

  if (!sessions.length) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
        <header>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Overview</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Welcome, {firstName}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Start a roleplay conversation to get rubric-based content scores, delivery feedback, and a progress baseline.
          </p>
        </header>

        <div className="mt-8">
          <EmptyState
            icon={Users}
            title="No practice sessions yet"
            description="Pick a persona and hold a 4-turn conversation. PresentIQ reacts to what you say, scores the content on a rubric, and adds delivery feedback."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button asChild variant="hero" size="lg">
                  <Link to="/roleplay">
                    <Users className="h-4 w-4" /> Start a roleplay
                  </Link>
                </Button>
                <Button asChild variant="glass" size="lg">
                  <Link to="/recorder">
                    <Mic className="h-4 w-4" /> Solo practice
                  </Link>
                </Button>
              </div>
            }
          />
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {[
            {
              icon: Target,
              title: "See what to fix first",
              text: "Every metric is scored against an ideal target and ranked by impact, with the exact adjustment and drill.",
            },
            {
              icon: TrendingUp,
              title: "Track real improvement",
              text: "The next session is compared with your previous ones so you can see which gaps are closing.",
            },
            {
              icon: ShieldCheck,
              title: "Private to your account",
              text: "Recordings, transcripts, scores, and reports are isolated per user behind JWT authentication.",
            },
          ].map((item) => (
            <div key={item.title} className="rounded-2xl border bg-card/60 p-5 shadow-card backdrop-blur">
              <div className="grid h-10 w-10 place-items-center rounded-xl [background-image:var(--gradient-primary)] text-primary-foreground">
                <item.icon className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-semibold">{item.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.text}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const latestAnalysis = latest?.analysis;
  const priorityFixes = latestAnalysis?.priority_fixes?.filter((g) => g.status !== "not_measured") ?? [];
  const measuredGaps = latestAnalysis?.gaps.filter((g) => g.status !== "not_measured") ?? [];
  const notMeasured = latestAnalysis?.gaps.filter((g) => g.status === "not_measured") ?? [];
  const scoreHistory = progress?.score_history?.map((h) => ({ name: h.label, score: h.score })) ?? [];
  const overall = progress?.overall;
  const categories = latestAnalysis?.category_scores ?? {};
  const recent = [...sessions].sort((a, b) => +new Date(b.date) - +new Date(a.date)).slice(0, 3);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      {error && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[color:var(--warning)]/30 bg-[color:var(--warning)]/10 px-4 py-3 text-xs text-[color:var(--warning)]">
          <span>{error}</span>
          <Button variant="glass" size="sm" onClick={() => refresh()}>
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </Button>
        </div>
      )}

      <motion.header
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Overview</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Welcome back, {firstName}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Here is what to fix next and how your delivery is changing over time.
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="glass">
            <Link to="/analytics">View progress</Link>
          </Button>
          <Button asChild variant="hero">
            <Link to="/roleplay"><Users className="h-4 w-4" /> Start roleplay</Link>
          </Button>
        </div>
      </motion.header>

      {/* Top summary */}
      <section className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden rounded-2xl border bg-card/60 p-5 shadow-card backdrop-blur"
        >
          <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full opacity-30 blur-2xl [background-image:var(--gradient-primary)]" />
          <div className="relative flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Latest score</p>
              <p className="mt-2 text-4xl font-semibold tabular-nums tracking-tight">{latest?.overallScore ?? 0}<span className="text-base text-muted-foreground">/100</span></p>
              <p className="mt-1 text-xs text-muted-foreground">
                {latestAnalysis?.grade || "Pending"} · {latest?.title}
              </p>
            </div>
            <CircularProgress value={latest?.overallScore ?? 0} size={82} stroke={7} sublabel="" />
          </div>
        </motion.div>

        <MetricCard
          label="Improvement vs baseline"
          value={overall?.change ?? 0}
          suffix=" pts"
          icon={TrendingUp}
          gradient="success"
          trend={overall?.change_pct ?? undefined}
          trendLabel="vs first session"
        />

        <MetricCard
          label="Sessions analyzed"
          value={sessions.length}
          icon={Sparkles}
          gradient="violet"
        />

        {(() => {
          const totalSeconds = progress?.total_practice_seconds ?? sessions.reduce((a, s) => a + s.duration, 0);
          const useSeconds = totalSeconds < 60;
          return (
            <MetricCard
              label="Practice time"
              value={useSeconds ? totalSeconds : Math.round(totalSeconds / 6) / 10}
              suffix={useSeconds ? "s" : "min"}
              decimals={useSeconds ? 0 : 1}
              icon={Clock}
              gradient="cyan"
            />
          );
        })()}
      </section>

      {/* Improvement banner */}
      {progress && progress.has_baseline && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card/50 px-5 py-4 backdrop-blur"
        >
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-xl [background-image:var(--gradient-success)] text-primary-foreground">
              <TrendingUp className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-medium">{progress.summary}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {progress.has_enough_data
                  ? `Baseline ${progress.overall.first} → latest ${progress.overall.latest} across ${progress.sessions_analyzed} sessions · average ${progress.overall.average}`
                  : "Baseline recorded. One more session unlocks comparison and trend tracking."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {progress.overall.change !== 0 && (
              <TrendPill
                direction={progress.overall.direction}
                text={`${progress.overall.change > 0 ? "+" : ""}${progress.overall.change} pts`}
              />
            )}
            <Button asChild variant="glass" size="sm">
              <Link to="/analytics">Full progress report <ArrowRight className="h-3.5 w-3.5" /></Link>
            </Button>
          </div>
        </motion.div>
      )}

      {/* Focus + progress chart */}
      <section className="mt-6 grid gap-4 lg:grid-cols-5">
        <ChartCard
          title="Score over time"
          description="Every analysed session, oldest to newest"
          className="lg:col-span-2"
          action={progress?.has_enough_data ? <TrendPill direction={progress.overall.direction} text={`${progress.overall.change > 0 ? "+" : ""}${progress.overall.change} pts`} /> : undefined}
        >
          <TrendArea data={scoreHistory} dataKey="score" color={CHART_COLORS.primary} height={230} />
          <div className="mt-2 flex flex-wrap gap-2">
            {Object.values(categories).map((cat) => (
              <div key={cat.key} className="flex items-center gap-2 rounded-lg border bg-background/40 px-2.5 py-1.5 text-xs">
                <span className="text-muted-foreground">{CATEGORY_LABEL[cat.key] || cat.label}</span>
                <span className="font-semibold tabular-nums">{cat.score === null ? "—" : Math.round(cat.score)}</span>
                {progress?.categories?.[cat.key] && progress.categories[cat.key].change !== 0 && (
                  <span className={progress.categories[cat.key].change > 0 ? "text-[color:var(--success)]" : "text-destructive"}>
                    {progress.categories[cat.key].change > 0 ? "+" : ""}{progress.categories[cat.key].change}
                  </span>
                )}
              </div>
            ))}
          </div>
        </ChartCard>

        <div className="lg:col-span-3">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold">What to fix next</h2>
              <p className="text-xs text-muted-foreground">
                Prioritised adjustments from your latest session{latest ? ` · ${latest.title}` : ""}
              </p>
            </div>
            {latest && (
              <Button asChild variant="glass" size="sm">
                <Link to="/sessions/$id" params={{ id: latest.id }}>
                  Full report <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            )}
          </div>

          {priorityFixes.length > 0 ? (
            <div className="space-y-3">
              {priorityFixes.slice(0, 3).map((gap, i) => (
                <GapCard key={gap.metric} gap={gap} rank={i + 1} compact delay={i * 0.05} />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-[color:var(--success)]/30 bg-[color:var(--success)]/5 p-5">
              <div className="flex items-center gap-2 text-[color:var(--success)]">
                <CheckCircle2 className="h-4 w-4" />
                <p className="text-sm font-semibold">No high-priority gaps in your latest session</p>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Keep rehearsing the same structure and focus on maintaining consistency.
              </p>
            </div>
          )}

          {notMeasured.length > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              Not measured in the latest session: {notMeasured.map((g) => g.label).join(", ")}.{" "}
              {notMeasured.some((g) => ["eye_contact_percentage", "posture_score", "head_stability_score", "fidget_score"].includes(g.metric))
                ? "Enable the camera to unlock presence signals."
                : "Record with the microphone to unlock speech signals."}
            </p>
          )}
        </div>
      </section>

      {/* Gap overview table */}
      {measuredGaps.length > 0 && latest && (
        <ChartCard
          title="All metric gaps"
          description="Current value vs. ideal target — the white line marks the on-track threshold"
          className="mt-6"
          action={<StatusBadge status={latestAnalysis?.overall_status || "not_measured"} label={latestAnalysis?.grade} />}
        >
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {measuredGaps.map((gap) => (
              <div key={gap.metric} className="rounded-xl border bg-background/40 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{gap.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{gap.current_display}</span> · target {gap.target}
                    </p>
                  </div>
                  <StatusBadge status={gap.status} label={gap.status_label} />
                </div>
                <div className="mt-2.5">
                  <GapScoreBar gap={gap} />
                </div>
              </div>
            ))}
          </div>
        </ChartCard>
      )}

      {/* Recurring gaps */}
      {progress && progress.recurring_gaps.length > 0 && progress.sessions_analyzed >= 2 && (
        <ChartCard
          title="Recurring gaps across recent sessions"
          description="Weaknesses that keep showing up — these deserve dedicated practice"
          className="mt-6"
        >
          <div className="grid gap-3 md:grid-cols-2">
            {progress.recurring_gaps.slice(0, 4).map((gap) => (
              <div key={gap.metric} className="rounded-xl border bg-background/40 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{gap.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Flagged in {gap.count} of your last {gap.sessions_considered} sessions
                    </p>
                  </div>
                  <StatusBadge status={gap.latest_status} />
                </div>
                {gap.fix && (
                  <p className="mt-2.5 text-xs leading-relaxed">
                    <span className="font-semibold text-primary">Adjustment:</span> {gap.fix}
                  </p>
                )}
                {gap.drill && (
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    <span className="font-semibold text-foreground">Drill:</span> {gap.drill}
                  </p>
                )}
              </div>
            ))}
          </div>
        </ChartCard>
      )}

      {/* Recent sessions + averages */}
      <section className="mt-6 grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Recent sessions</h2>
            <Button asChild variant="ghost" size="sm">
              <Link to="/sessions">View all <ArrowRight className="h-3.5 w-3.5" /></Link>
            </Button>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {recent.map((s) => <SessionCard key={s.id} session={s} />)}
          </div>
        </div>

        <ChartCard title="Account averages" description="Across all your measured sessions">
          <div className="space-y-3">
            {[
              { label: "Eye contact", value: avg.eyeContact, suffix: "%", icon: Eye },
              { label: "Speaking pace", value: avg.wpm, suffix: " WPM", icon: Gauge },
              { label: "Filler words", value: avg.fillerWords, suffix: "", icon: Activity },
              { label: "Posture", value: avg.postureScore, suffix: " pts", icon: ShieldCheck },
              { label: "Overall score", value: avg.overall, suffix: "/100", icon: BarChart3 },
            ].map((item) => (
              <div key={item.label} className="flex items-center justify-between gap-3 rounded-xl border bg-background/40 px-3 py-2.5">
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <item.icon className="h-3.5 w-3.5 text-primary" /> {item.label}
                </span>
                <span className="text-sm font-semibold tabular-nums">
                  {item.value === null ? "—" : `${item.value}${item.suffix}`}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <CalendarDays className="h-3 w-3" /> Private to {user?.email}
          </p>
        </ChartCard>
      </section>
    </div>
  );
}

function DashboardLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="h-8 w-56 animate-pulse rounded-lg bg-muted/60" />
      <div className="mt-2 h-4 w-80 animate-pulse rounded bg-muted/40" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-32 animate-pulse rounded-2xl border bg-card/40" />
        ))}
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-5">
        <div className="h-80 animate-pulse rounded-2xl border bg-card/40 lg:col-span-2" />
        <div className="h-80 animate-pulse rounded-2xl border bg-card/40 lg:col-span-3" />
      </div>
    </div>
  );
}
