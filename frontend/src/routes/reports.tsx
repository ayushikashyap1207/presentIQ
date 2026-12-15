import { createFileRoute, Link } from "@tanstack/react-router";
import { Download, TrendingUp, TrendingDown, Minus, CalendarRange, Mic, Clock, Target, CheckCircle2 } from "lucide-react";
import { useSessionStore } from "@/store";
import { ChartCard } from "@/components/common/chart-card";
import { TrendPill } from "@/components/common/trend-pill";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";
import { buildPeriodStats, fmtHours, type PeriodStats } from "@/lib/analytics";
import { fmtDate } from "@/lib/format";
import { CATEGORY_LABEL } from "@/constants";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/reports")({
  head: () => ({
    meta: [
      { title: "Reports · PresentIQ" },
      { name: "description", content: "Real weekly and monthly reports generated from your own session history." },
    ],
  }),
  component: ReportsPage,
});

function ReportsPage() {
  const sessions = useSessionStore((s) => s.sessions);
  const loading = useSessionStore((s) => s.loading);

  if (loading && !sessions.length) {
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!sessions.length) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
        <header>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Reports</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Periodic reports</h1>
        </header>
        <div className="mt-8">
          <EmptyState
            icon={CalendarRange}
            title="No reports yet"
            description="Reports summarise the sessions you record. Everything here is computed from your real history — nothing is pre-filled."
            action={<Button asChild variant="hero"><Link to="/recorder"><Mic className="h-4 w-4" /> Record a session</Link></Button>}
          />
        </div>
      </div>
    );
  }

  const week = buildPeriodStats(sessions, 7);
  const month = buildPeriodStats(sessions, 30);
  const all = buildPeriodStats(sessions, 36500);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Reports</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Your periodic reports</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Generated from {sessions.length} private session{sessions.length === 1 ? "" : "s"} · updated {fmtDate(new Date().toISOString())}
          </p>
        </div>
        <Button variant="glass" onClick={() => window.print()}>
          <Download className="h-4 w-4" /> Save / Print
        </Button>
      </header>

      <section className="mt-6 grid gap-4 lg:grid-cols-2">
        <ReportCard title="This week" period="Rolling last 7 days" stats={week} />
        <ReportCard title="This month" period="Rolling last 30 days" stats={month} />
      </section>

      {/* All-time improvement summary */}
      <ChartCard
        title="All-time snapshot"
        description="Baseline vs latest across every analysed metric"
        className="mt-6"
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border bg-background/40 p-4">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Total sessions</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums">{all.count}</p>
            <p className="mt-1 text-xs text-muted-foreground">{fmtHours(all.totalSeconds)} practiced</p>
          </div>
          <div className="rounded-2xl border bg-background/40 p-4">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Average score</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums">{all.avgScore ?? "—"}</p>
            <p className="mt-1 text-xs text-muted-foreground">Best {all.bestScore ?? "—"}/100</p>
          </div>
          <div className="rounded-2xl border bg-background/40 p-4">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Top recurring gap</p>
            <p className="mt-1 text-lg font-semibold">{all.recurringGaps[0]?.label ?? "None"}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {all.recurringGaps[0]
                ? `Flagged in ${all.recurringGaps[0].count} session${all.recurringGaps[0].count === 1 ? "" : "s"}`
                : "No repeated weaknesses found"}
            </p>
          </div>
          <div className="rounded-2xl border bg-background/40 p-4">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Most consistent strength</p>
            <p className="mt-1 text-lg font-semibold">{all.strengths[0]?.label ?? "—"}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {all.strengths[0] ? `Strong in ${all.strengths[0].count} session${all.strengths[0].count === 1 ? "" : "s"}` : "Keep practicing to build a strength"}
            </p>
          </div>
        </div>
      </ChartCard>
    </div>
  );
}

function ReportCard({ title, period, stats }: { title: string; period: string; stats: PeriodStats }) {
  const delta = stats.comparison.scoreDelta;
  const direction = delta === null ? "stable" : delta > 0 ? "improved" : delta < 0 ? "declined" : "stable";

  return (
    <div className="rounded-2xl border bg-card/60 p-5 shadow-card backdrop-blur">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">{period}</p>
          <h2 className="mt-0.5 text-lg font-semibold">{title}</h2>
        </div>
        {delta !== null && (
          <TrendPill
            direction={direction}
            text={delta === 0 ? "No change vs prior period" : `${delta > 0 ? "+" : ""}${delta} pts vs prior period`}
          />
        )}
      </div>

      {stats.count === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">
          No sessions recorded in this period.
          <Button asChild variant="glass" size="sm" className="mt-3">
            <Link to="/recorder">Record a session</Link>
          </Button>
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <MiniStat icon={Mic} label="Sessions" value={`${stats.count}`} sub={`${stats.comparison.sessionsDelta >= 0 ? "+" : ""}${stats.comparison.sessionsDelta} vs prior`} />
            <MiniStat icon={TrendingUp} label="Avg score" value={stats.avgScore !== null ? `${stats.avgScore}` : "—"} sub={stats.bestScore !== null ? `Best ${stats.bestScore}` : "No score"} />
            <MiniStat icon={Clock} label="Practice" value={fmtHours(stats.totalSeconds)} sub={`${stats.comparison.previousCount} prior sessions`} />
          </div>

          {Object.keys(stats.categories).length > 0 && (
            <div className="mt-4 space-y-2.5">
              {Object.entries(stats.categories).map(([key, value]) => (
                <div key={key}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">{CATEGORY_LABEL[key] || key}</span>
                    <span className="tabular-nums text-muted-foreground">{value ?? "—"}/100</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted/60">
                    <div className="h-full rounded-full [background-image:var(--gradient-primary)]" style={{ width: `${value ?? 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border bg-background/40 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[color:var(--success)]">
                <CheckCircle2 className="h-3.5 w-3.5" /> What worked
              </p>
              {stats.strengths.length ? (
                <ul className="mt-2 space-y-1.5 text-xs">
                  {stats.strengths.slice(0, 3).map((s) => (
                    <li key={s.label}>• {s.label} <span className="text-muted-foreground">({s.count}×)</span></li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1.5 text-xs text-muted-foreground">No strength-band metrics yet in this period.</p>
              )}
            </div>

            <div className="rounded-xl border bg-background/40 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[color:var(--warning)]">
                <Target className="h-3.5 w-3.5" /> Focus gaps
              </p>
              {stats.recurringGaps.length ? (
                <ul className="mt-2 space-y-1.5 text-xs">
                  {stats.recurringGaps.slice(0, 3).map((g) => (
                    <li key={g.label}>• {g.label} <span className="text-muted-foreground">({g.count}×)</span></li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1.5 text-xs text-muted-foreground">No recurring gaps flagged in this period.</p>
              )}
            </div>
          </div>

          {stats.recommended && (
            <div className="mt-4 rounded-xl border border-primary/25 bg-primary/5 p-3.5">
              <p className="text-xs font-semibold text-primary">
                Recommended next focus: {stats.recommended.label}
                <span className="ml-2 font-normal text-muted-foreground">({stats.recommended.reason})</span>
              </p>
              {stats.recommended.fix && <p className="mt-1.5 text-xs leading-relaxed">{stats.recommended.fix}</p>}
              {stats.recommended.drill && (
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Drill: {stats.recommended.drill}</p>
              )}
            </div>
          )}

          {stats.bestSession && (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border bg-background/40 px-3.5 py-2.5 text-xs">
              <span className="text-muted-foreground">Best session this period</span>
              <Link to="/sessions/$id" params={{ id: stats.bestSession.id }} className="font-medium text-primary hover:underline">
                {stats.bestSession.title} ({stats.bestSession.overallScore}/100)
              </Link>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function MiniStat({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: any;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-xl border bg-background/40 p-3">
      <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
        <Icon className="h-3 w-3" /> {label}
      </p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      <p className={cn("mt-0.5 text-[10px] text-muted-foreground")}>{sub}</p>
    </div>
  );
}
