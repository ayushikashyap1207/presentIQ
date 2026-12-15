import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Download, Dumbbell,
  Lightbulb, ListChecks, Loader2, MessageSquare, MessageSquareText, Send, Sparkles,
  ThumbsUp, TrendingUp, TrendingDown, Minus, Quote, BookOpen,
} from "lucide-react";
import type { ChatCitation, ChatMessage as ChatMessageType, Session, Turn } from "@/types";
import { useSessionStore } from "@/store";
import { askCoach, getChatMessages, getSession, sendChatMessage } from "@/lib/api";
import { ChartCard } from "@/components/common/chart-card";
import { MetricRadar, CHART_COLORS } from "@/components/common/charts";
import { Timeline } from "@/components/common/timeline";
import { GapCard, GapScoreBar } from "@/components/common/gap-card";
import { StatusBadge } from "@/components/common/status-badge";
import { TrendPill } from "@/components/common/trend-pill";
import { CircularProgress } from "@/components/common/circular-progress";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { fmtDate, fmtDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CATEGORY_LABEL, MODE_LABEL } from "@/constants";

export const Route = createFileRoute("/sessions/$id")({
  head: ({ params }) => ({
    meta: [
      { title: `Session report · PresentIQ` },
      { name: "description", content: "Detailed gap analysis, action plan, and comparison with your previous session." },
    ],
  }),
  component: SessionDetail,
});

function SessionDetail() {
  const { id } = Route.useParams();
  const storeSession = useSessionStore((s) => s.sessions.find((x) => x.id === id));
  const [session, setSession] = useState<Session | null>(storeSession ?? null);
  const [loading, setLoading] = useState(!storeSession || !storeSession.comparison);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    getSession(id)
      .then((fresh) => {
        if (!active) return;
        setSession(fresh);
        setError(null);
        // Sync back into the session list so navigation stays consistent.
        useSessionStore.setState((state) => ({
          sessions: state.sessions.map((s) => (s.id === fresh.id ? { ...s, ...fresh } : s)),
        }));
      })
      .catch((e: any) => {
        if (!active) return;
        setError(e?.message || "Could not load this session report.");
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id]);

  if (loading && !session) {
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <div className="text-center">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
          <p className="mt-3 text-sm text-muted-foreground">Loading your private report…</p>
        </div>
      </div>
    );
  }

  if (error && !session) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 sm:px-6 lg:px-8">
        <EmptyState
          icon={AlertTriangle}
          title="Session not found"
          description={error}
          action={<Button asChild variant="hero"><Link to="/sessions">Back to sessions</Link></Button>}
        />
      </div>
    );
  }

  if (!session) return null;

  const analysis = session.analysis;
  const m = session.metrics;
  const measuredGaps = analysis?.gaps.filter((g) => g.status !== "not_measured") ?? [];
  const unmeasuredGaps = analysis?.gaps.filter((g) => g.status === "not_measured") ?? [];
  const priorityMetrics = new Set((analysis?.priority_fixes ?? []).map((g) => g.metric));
  const otherGaps = measuredGaps.filter((g) => !priorityMetrics.has(g.metric));
  const priorityFixes = analysis?.priority_fixes?.filter((g) => g.status !== "not_measured") ?? [];

  const radar = (analysis?.gaps ?? [])
    .filter((g) => g.score !== null)
    .map((g) => ({ metric: g.label.split(" ")[0], value: Math.round(g.score ?? 0), full: 100 }));

  const exercises = session.exercises.length
    ? session.exercises
    : (analysis?.priority_fixes ?? []).filter((g) => g.drill).map((g) => g.drill as string);

  const ready = !!analysis && analysis.measured_metrics > 0;
  const score = session.overallScore;
  const isRoleplay = !!session.roleplay;
  const userTurns = session.turns.filter((t) => t.role === "user");
  const hasChat = session.turns.length > 0;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <Link to="/sessions" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to sessions
      </Link>

      <header className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {MODE_LABEL[session.mode]} · {fmtDate(session.date)}
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">{session.title || "Session report"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {fmtDuration(session.duration)} · {analysis?.measured_metrics ?? 0} of {analysis?.total_metrics ?? 9} signals measured
            {loading && <span className="ml-2 inline-flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> refreshing</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="glass" onClick={() => window.print()}>
            <Download className="h-4 w-4" /> Save / Print report
          </Button>
          <Button asChild variant="hero">
            <Link to={session.roleplay ? "/roleplay" : "/recorder"}>
              <Sparkles className="h-4 w-4" /> {session.roleplay ? "New roleplay" : "Record next session"}
            </Link>
          </Button>
        </div>
      </header>

      {!ready ? (
        <div className="mt-8">
          <EmptyState
            icon={Loader2}
            title="Analysis is not ready for this session"
            description="Recordings need to finish transcribing, analysing signals, and generating coaching feedback before a gap report appears."
            action={<Button asChild variant="hero"><Link to="/recorder">Record a session</Link></Button>}
          />
        </div>
      ) : (
        <>
          {/* Score summary */}
          <section className="mt-6 grid gap-4 lg:grid-cols-[1.2fr_2fr]">
            <div className="relative overflow-hidden rounded-3xl border bg-card/60 p-6 shadow-card backdrop-blur">
              <div className="absolute -right-16 -top-16 h-44 w-44 rounded-full opacity-25 blur-3xl [background-image:var(--gradient-primary)]" />
              <div className="relative flex items-center gap-5">
                <CircularProgress value={score} size={112} stroke={9} label="Overall" sublabel="/100" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-semibold">{analysis?.grade}</h2>
                    <StatusBadge status={analysis?.overall_status || "not_measured"} />
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{analysis?.summary}</p>
                </div>
              </div>
              {session.comparison && (
                <div className="relative mt-5 flex items-center justify-between gap-3 rounded-2xl border bg-background/40 px-4 py-3">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Compared with previous session</p>
                    <p className="mt-0.5 text-sm font-semibold">
                      {session.comparison.overall_previous} → {session.comparison.overall_current}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        ({fmtDate(session.comparison.previous_date || session.date)})
                      </span>
                    </p>
                  </div>
                  <TrendPill
                    direction={session.comparison.overall_direction}
                    text={
                      session.comparison.overall_delta === 0
                        ? "No change"
                        : `${session.comparison.overall_delta > 0 ? "+" : ""}${session.comparison.overall_delta} pts`
                    }
                  />
                </div>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              {Object.values(analysis?.category_scores ?? {}).map((cat) => {
                const delta = session.comparison?.categories?.[cat.key];
                return (
                  <div key={cat.key} className="rounded-2xl border bg-card/60 p-5 shadow-card backdrop-blur">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                          {CATEGORY_LABEL[cat.key] || cat.label}
                        </p>
                        <p className="mt-2 text-3xl font-semibold tabular-nums">
                          {cat.score === null ? "—" : Math.round(cat.score)}
                          <span className="text-sm text-muted-foreground">/100</span>
                        </p>
                      </div>
                      <StatusBadge status={cat.status} />
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{cat.description}</p>
                    {delta && (
                      <div className="mt-3 flex items-center gap-2 border-t pt-3">
                        <TrendPill
                          direction={delta.direction}
                          text={delta.delta === 0 ? "Stable" : `${delta.delta > 0 ? "+" : ""}${delta.delta} pts`}
                        />
                        <span className="text-[11px] text-muted-foreground">vs previous</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {isRoleplay && session.contentSummary && (
            <ChartCard
              title="Content assessment vs. delivery"
              description="Rubric scores for what you said, alongside the delivery signals above"
              className="mt-4"
              action={
                <span className="text-right">
                  <span className="block text-2xl font-semibold tabular-nums">
                    {session.contentSummary.overall_average.toFixed(1)}<span className="text-sm text-muted-foreground">/5</span>
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Content average</span>
                </span>
              }
            >
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {Object.values(session.contentSummary.dimensions).map((dimension) => (
                  <div key={dimension.key} className="rounded-xl border bg-background/40 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium">{dimension.label}</p>
                      <p className="text-xs font-semibold tabular-nums">{dimension.average.toFixed(1)}/5</p>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted/60">
                      <div
                        className="h-full rounded-full [background-image:var(--gradient-primary)]"
                        style={{ width: `${(dimension.average / 5) * 100}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-[10px] text-muted-foreground">{dimension.count} scored answer{dimension.count === 1 ? "" : "s"}</p>
                  </div>
                ))}
              </div>
              {session.contentScores[0]?.model && (
                <p className="mt-3 text-[10px] text-muted-foreground">
                  Rubric judge: {session.contentScores[0].model} · prompt {session.contentScores[0].promptVersion || "content-v1"}
                </p>
              )}
            </ChartCard>
          )}

          <Tabs defaultValue="action" className="mt-6">
            <TabsList className="glass flex-wrap">
              <TabsTrigger value="action">Action plan</TabsTrigger>
              <TabsTrigger value="signals">All signals</TabsTrigger>
              {isRoleplay && <TabsTrigger value="content">Content rubric</TabsTrigger>}
              {hasChat && <TabsTrigger value="chat">Coach chat</TabsTrigger>}
              <TabsTrigger value="feedback">Coaching feedback</TabsTrigger>
              <TabsTrigger value="knowledge">Knowledge Q&amp;A</TabsTrigger>
              <TabsTrigger value="timeline">Timeline & transcript</TabsTrigger>
            </TabsList>

            <TabsContent value="action" className="mt-4 space-y-4">
              <div>
                <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-semibold tracking-tight">Your adjustment plan</h2>
                    <p className="text-xs text-muted-foreground">
                      Ranked by impact on your overall delivery score. Each fix includes a drill you can run today.
                    </p>
                  </div>
                  {priorityFixes.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <ListChecks className="h-3.5 w-3.5" /> {priorityFixes.length} prioritised adjustment{priorityFixes.length > 1 ? "s" : ""}
                    </span>
                  )}
                </div>
                {priorityFixes.length > 0 ? (
                  <div className="space-y-3">
                    {priorityFixes.map((gap, i) => (
                      <GapCard key={gap.metric} gap={gap} rank={i + 1} delay={i * 0.05} />
                    ))}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-[color:var(--success)]/30 bg-[color:var(--success)]/5 p-5">
                    <div className="flex items-center gap-2 text-[color:var(--success)]">
                      <CheckCircle2 className="h-4 w-4" />
                      <p className="text-sm font-semibold">No urgent gaps in this session</p>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Every measured signal is in the on-track or strength range. Record another session to confirm consistency.
                    </p>
                  </div>
                )}
              </div>

              {/* Session-over-session comparison */}
              {session.comparison && session.comparison.metrics.length > 0 && (
                <ChartCard
                  title="What changed vs your previous session"
                  description={`Previous session on ${fmtDate(session.comparison.previous_date || session.date)} — green means the score moved toward the target`}
                >
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {session.comparison.metrics.map((delta) => (
                      <div key={delta.metric} className="flex items-center justify-between gap-3 rounded-xl border bg-background/40 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{delta.label}</p>
                          <p className="text-xs text-muted-foreground">
                            {delta.previous_display} → <span className="font-medium text-foreground">{delta.current_display}</span>
                          </p>
                        </div>
                        <ComparisonChange direction={delta.direction} delta={delta.score_delta} />
                      </div>
                    ))}
                  </div>
                </ChartCard>
              )}

              {otherGaps.length > 0 && (
                <ChartCard
                  title="Other signals"
                  description="Signals that were on track or already strong in this session"
                >
                  <div className="grid gap-3 md:grid-cols-2">
                    {otherGaps.map((gap) => (
                      <GapCard key={gap.metric} gap={gap} compact />
                    ))}
                  </div>
                </ChartCard>
              )}
            </TabsContent>

            <TabsContent value="signals" className="mt-4 space-y-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <ChartCard title="Metric balance" description="Every measured signal normalised to 0–100">
                  <MetricRadar data={radar} />
                </ChartCard>
                <ChartCard title="Measured vs. ideal target" description="Bars show your 0–100 score against each metric's ideal band">
                  <div className="space-y-4">
                    {measuredGaps.map((gap) => (
                      <div key={gap.metric}>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium">{gap.label}</span>
                          <span className="text-muted-foreground">
                            {gap.current_display} · target {gap.target}
                          </span>
                        </div>
                        <div className="mt-1.5">
                          <GapScoreBar gap={gap} />
                        </div>
                      </div>
                    ))}
                  </div>
                </ChartCard>
              </div>

              <ChartCard title="Full metrics table">
                <div className="overflow-x-auto rounded-xl border">
                  <table className="w-full text-sm">
                    <thead className="bg-accent/40 text-xs uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2.5 text-left">Signal</th>
                        <th className="px-4 py-2.5 text-left">Value</th>
                        <th className="px-4 py-2.5 text-left">Ideal target</th>
                        <th className="px-4 py-2.5 text-right">Score</th>
                        <th className="px-4 py-2.5 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(analysis?.gaps ?? []).map((gap) => (
                        <tr key={gap.metric} className="border-t">
                          <td className="px-4 py-2.5 font-medium">{gap.label}</td>
                          <td className="px-4 py-2.5">{gap.current_display}</td>
                          <td className="px-4 py-2.5 text-muted-foreground">{gap.target}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{gap.score === null ? "—" : Math.round(gap.score)}</td>
                          <td className="px-4 py-2.5 text-right"><StatusBadge status={gap.status} label={gap.status_label} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {unmeasuredGaps.length > 0 && (
                  <p className="mt-3 text-xs text-muted-foreground">
                    {unmeasuredGaps.map((g) => g.label).join(", ")} could not be measured in this session and are excluded from your overall score — no invented values are used.
                  </p>
                )}
              </ChartCard>
            </TabsContent>

            {isRoleplay && (
              <TabsContent value="content" className="mt-4 space-y-4">
                <ContentAssessment session={session} />
              </TabsContent>
            )}

            {hasChat && (
              <TabsContent value="chat" className="mt-4">
                <ChatPanel sessionId={session.id} />
              </TabsContent>
            )}

            <TabsContent value="knowledge" className="mt-4">
              <KnowledgePanel session={session} />
            </TabsContent>

            <TabsContent value="feedback" className="mt-4 space-y-4">
              {session.summary && (
                <ChartCard title="Coach summary">
                  <p className="text-sm leading-relaxed text-muted-foreground">{session.summary}</p>
                </ChartCard>
              )}
              <div className="grid gap-4 lg:grid-cols-3">
                <FeedbackList title="What worked" icon={ThumbsUp} tone="success" items={session.strengths} empty="No strengths were recorded for this session." />
                <FeedbackList title="Areas to improve" icon={AlertTriangle} tone="warning" items={session.improvements} empty="No improvement areas were flagged." />
                <FeedbackList title="Next-session suggestions" icon={Lightbulb} tone="primary" items={session.suggestions} empty="No extra suggestions." />
              </div>
              <ChartCard
                title={<span className="flex items-center gap-2"><Dumbbell className="h-4 w-4 text-[color:var(--violet)]" /> Practice drills for this session</span>}
                description="Targeted exercises generated from your measured gaps"
              >
                {exercises.length ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    {exercises.map((drill, i) => (
                      <div key={i} className="flex gap-3 rounded-xl border bg-background/40 p-3.5">
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md [background-image:var(--gradient-primary)] text-xs font-semibold text-primary-foreground">
                          {i + 1}
                        </span>
                        <p className="text-sm leading-relaxed">{drill}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No drills were generated for this session.</p>
                )}
              </ChartCard>
            </TabsContent>

            <TabsContent value="timeline" className="mt-4 grid gap-4 lg:grid-cols-2">
              <ChartCard title="Session timeline" description="Moments detected from your speech timestamps">
                {session.timeline.length ? (
                  <Timeline events={session.timeline} />
                ) : (
                  <p className="text-sm text-muted-foreground">No timeline events were detected for this session.</p>
                )}
              </ChartCard>
              <ChartCard
                title={<span className="flex items-center gap-2"><MessageSquareText className="h-4 w-4 text-primary" /> Transcript</span>}
                description="Private transcript stored only in your account"
              >
                {session.transcript ? (
                  <div className="max-h-[420px] overflow-y-auto rounded-xl border bg-background/40 p-4 text-sm leading-relaxed">
                    {session.transcript}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No transcript was saved for this session.</p>
                )}
              </ChartCard>
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}

function ContentAssessment({ session }: { session: Session }) {
  const userTurns = session.turns.filter((t) => t.role === "user");
  const byTurn = new Map<string, typeof session.contentScores>();
  for (const score of session.contentScores) {
    if (!score.turnId) continue;
    const list = byTurn.get(score.turnId) || [];
    list.push(score);
    byTurn.set(score.turnId, list);
  }

  if (!userTurns.length || !session.contentScores.length) {
    return (
      <ChartCard title="No content scores yet">
        <p className="text-sm text-muted-foreground">
          Content rubric scores appear after each answer is transcribed and judged.
        </p>
      </ChartCard>
    );
  }

  return (
    <div className="space-y-4">
      <ChartCard
        title="Rubric scores with transcript evidence"
        description="Each dimension is scored 1–5 from what you said, not how you appeared"
      >
        <div className="grid gap-3 md:grid-cols-2">
          {Object.values(session.contentSummary?.dimensions || {}).map((dimension) => (
            <div key={dimension.key} className="rounded-xl border bg-background/40 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">{dimension.label}</p>
                <span className="text-sm font-semibold tabular-nums">{dimension.average.toFixed(1)}/5</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted/60">
                <div
                  className="h-full rounded-full [background-image:var(--gradient-primary)]"
                  style={{ width: `${(dimension.average / 5) * 100}%` }}
                />
              </div>
              <p className="mt-1.5 text-[10px] text-muted-foreground">Best {dimension.best}/5 across {dimension.count} answers</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Judge: {session.contentScores[0]?.model || "rule-fallback"} · prompt {session.contentScores[0]?.promptVersion || "content-v1"}.
          Scores are based only on observable content and stored quotes; no emotion or personality inference is used.
        </p>
      </ChartCard>

      {userTurns.map((turn, index) => {
        const scores = byTurn.get(turn.id) || [];
        if (!scores.length) return null;
        return (
          <ChartCard
            key={turn.id}
            title={`Answer ${index + 1}`}
            description={`${turn.durationSeconds.toFixed(0)}s · ${new Date(turn.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
          >
            <div className="rounded-xl border bg-background/40 p-4 text-sm leading-relaxed">
              {turn.transcript || turn.text}
            </div>
            <div className="mt-3 space-y-2.5">
              {scores.map((score) => (
                <div key={score.id} className="rounded-xl border bg-background/40 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium">{score.dimensionLabel}</p>
                    <span className={cn(
                      "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                      score.score >= 4
                        ? "border-[color:var(--success)]/30 bg-[color:var(--success)]/10 text-[color:var(--success)]"
                        : score.score >= 3
                          ? "border-[color:var(--warning)]/30 bg-[color:var(--warning)]/10 text-[color:var(--warning)]"
                          : "border-destructive/30 bg-destructive/10 text-destructive",
                    )}>
                      {score.score}/5
                    </span>
                  </div>
                  {score.evidenceQuote && (
                    <p className="mt-2 flex gap-1.5 text-xs italic text-muted-foreground">
                      <Quote className="mt-0.5 h-3 w-3 shrink-0" /> “{score.evidenceQuote}”
                    </p>
                  )}
                  {score.rationale && <p className="mt-1.5 text-xs">{score.rationale}</p>}
                </div>
              ))}
            </div>
          </ChartCard>
        );
      })}
    </div>
  );
}

function fmtSeconds(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function CitationChips({ citations }: { citations: ChatCitation[] }) {
  if (!citations.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {citations.map((citation, index) => (
        <span
          key={`${citation.turn_index}-${citation.start}-${index}`}
          className="inline-flex max-w-full items-center gap-1 rounded-lg border border-primary/25 bg-primary/5 px-2 py-1 text-[10px] text-primary"
          title={citation.quote}
        >
          <MessageSquareText className="h-3 w-3 shrink-0" />
          {fmtSeconds(citation.start)}–{fmtSeconds(citation.end)} · “{citation.quote.slice(0, 70)}{citation.quote.length > 70 ? "…" : ""}”
        </span>
      ))}
    </div>
  );
}

function ChatPanel({ sessionId }: { sessionId: string }) {
  const [messages, setMessages] = useState<ChatMessageType[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    getChatMessages(sessionId)
      .then((history) => active && setMessages(history))
      .catch((e: any) => active && setError(e?.message || "Could not load chat history."))
      .finally(() => active && setHistoryLoading(false));
    return () => {
      active = false;
    };
  }, [sessionId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, loading]);

  const send = async (text: string) => {
    const value = text.trim();
    if (!value || loading) return;
    setError(null);
    setInput("");
    const userMessage: ChatMessageType = {
      id: `local-user-${Date.now()}`,
      role: "user",
      content: value,
      citations: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMessage]);
    setLoading(true);
    try {
      const response = await sendChatMessage(sessionId, value);
      setMessages((prev) => [
        ...prev,
        {
          id: `local-coach-${Date.now()}`,
          role: "coach",
          content: response.answer,
          citations: response.citations || [],
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (e: any) {
      setError(e?.message || "The coach could not answer that question.");
    } finally {
      setLoading(false);
    }
  };

  const suggestions = [
    "How was my structure across the answers?",
    "What weakness keeps recurring across sessions?",
    "Quote my strongest evidence.",
    "What should I improve in my next attempt?",
  ];

  return (
    <ChartCard
      title="Ask the coach"
      description="Answers are grounded in this session's transcript, scores and timeline"
    >
      {historyLoading ? (
        <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading conversation…
        </div>
      ) : (
        <div className="max-h-[420px] space-y-4 overflow-y-auto pr-1">
          {messages.length === 0 && (
            <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
              Ask about a specific moment, a rubric score, or what to do differently next time. If the data
              doesn't support an answer, the coach will say so instead of inventing one.
            </div>
          )}
          {messages.map((message) => (
            <div key={message.id} className={cn("flex gap-2.5", message.role === "user" && "justify-end")}>
              <div
                className={cn(
                  "max-w-[85%] rounded-2xl border px-3.5 py-2.5 text-sm leading-relaxed",
                  message.role === "user" ? "bg-primary/10" : "bg-background/40",
                )}
              >
                {message.content}
                {message.role === "coach" && <CitationChips citations={message.citations || []} />}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-2 rounded-xl border bg-background/40 px-3 py-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> Checking the transcript and metrics…
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      )}

      {error && <p className="mt-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>}

      {messages.length === 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              onClick={() => send(suggestion)}
              className="rounded-full border bg-background/40 px-3 py-1.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4 flex gap-2">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about a moment or a rubric score…"
          rows={2}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
        />
        <Button variant="hero" size="lg" className="h-auto shrink-0" onClick={() => send(input)} disabled={!input.trim() || loading}>
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </ChartCard>
  );
}

const SOURCE_LABELS: Record<string, string> = {
  filler_words_research: "Filler Words Research",
  speech_coaching: "Speech Coaching",
  posture_eye_contact: "Posture & Eye Contact",
  body_language: "Body Language",
  wpm_norms: "Speech Rate Norms",
};

function formatSourceName(raw: string): string {
  const normalized = raw.replace(/\.md$/i, "");
  return SOURCE_LABELS[normalized] ?? normalized.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function KnowledgePanel({ session }: { session: Session }) {
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [answerSources, setAnswerSources] = useState<string[]>([]);
  const [chunksUsed, setChunksUsed] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sessionSources = session.sources || [];

  const handleAsk = async () => {
    if (!question.trim() || asking) return;
    setAsking(true);
    setAnswer(null);
    setError(null);
    setAnswerSources([]);
    try {
      const m = session.metrics;
      const metricsPayload: Record<string, number> = {};
      const add = (key: string, value: number | null) => {
        if (value !== null && value >= 0) metricsPayload[key] = value;
      };
      add("eye_contact_percentage", m.eyeContact);
      add("average_wpm", m.wpm);
      add("filler_words_count", m.fillerWords);
      add("pitch_variance", m.pitchVariance);
      add("volume_consistency", m.volumeConsistency);
      add("posture_score", m.postureScore);
      add("head_stability_score", m.headStability);
      const result = await askCoach(question.trim(), metricsPayload);
      setAnswer(result.answer);
      setAnswerSources(result.sources || []);
      setChunksUsed(result.chunks_used);
    } catch (e: any) {
      setError("The knowledge service is currently unavailable. Try again, or use the grounded coach chat on this session.");
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.6fr]">
      <ChartCard
        title={
          <span className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-primary" /> Knowledge sources
          </span>
        }
        description="RAG research chunks used to ground coaching feedback"
      >
        {sessionSources.length > 0 ? (
          <ul className="space-y-2">
            {sessionSources.map((source) => (
              <li key={source} className="flex items-center gap-2 rounded-lg bg-accent/40 px-3 py-2 text-sm">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full [background-image:var(--gradient-primary)]" />
                {formatSourceName(source)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            No retrieved knowledge sources were recorded for this session. Sources appear here when the RAG knowledge base
            is available and used to generate feedback.
          </p>
        )}
        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
          The RAG layer searches curated notes on filler words, pace norms, posture, eye contact and body language.
          If ChromaDB or an LLM provider is unavailable, the session uses deterministic fallbacks and this stays empty.
        </p>
      </ChartCard>

      <ChartCard
        title="Ask the knowledge base"
        description="General coaching questions answered from the local RAG knowledge base, not your transcript"
      >
        <div className="space-y-2">
          <Textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. How do I stop saying um? What is a good WPM for interviews?"
            rows={2}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleAsk();
              }
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground">
              For session-specific questions like “why was my pace bad at 0:25?”, use the grounded coach chat.
            </p>
            <Button variant="hero" onClick={handleAsk} disabled={!question.trim() || asking}>
              {asking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {asking ? "Asking…" : "Ask"}
            </Button>
          </div>
        </div>
        {error && (
          <p className="mt-3 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        )}
        {answer && (
          <div className="mt-4 rounded-xl border bg-background/40 p-4 text-sm leading-relaxed">
            <p className="whitespace-pre-wrap">{answer}</p>
            {answerSources.length > 0 && (
              <p className="mt-3 text-[11px] text-muted-foreground">
                Sources: {answerSources.map(formatSourceName).join(" · ")}
                {chunksUsed !== null ? ` · ${chunksUsed} chunks` : ""}
              </p>
            )}
          </div>
        )}
      </ChartCard>
    </div>
  );
}

function ComparisonChange({ direction, delta }: { direction: string; delta: number }) {
  if (direction === "improved") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[color:var(--success)]">
        <TrendingUp className="h-3.5 w-3.5" /> +{delta}
      </span>
    );
  }
  if (direction === "declined") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-destructive">
        <TrendingDown className="h-3.5 w-3.5" /> {delta}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
      <Minus className="h-3.5 w-3.5" /> 0
    </span>
  );
}

function FeedbackList({
  title,
  icon: Icon,
  tone,
  items,
  empty,
}: {
  title: string;
  icon: any;
  tone: "success" | "warning" | "primary";
  items: string[];
  empty: string;
}) {
  const toneClass =
    tone === "success"
      ? "[background-image:var(--gradient-success)]"
      : tone === "warning"
        ? "[background-image:var(--gradient-warning)]"
        : "[background-image:var(--gradient-primary)]";
  return (
    <ChartCard
      title={
        <span className="flex items-center gap-2">
          <span className={`grid h-7 w-7 place-items-center rounded-lg text-primary-foreground ${toneClass}`}>
            <Icon className="h-3.5 w-3.5" />
          </span>
          {title}
        </span>
      }
    >
      {items.length ? (
        <ul className="space-y-2 text-sm">
          {items.map((t, i) => (
            <li key={i} className="rounded-lg bg-accent/40 px-3 py-2 leading-relaxed">{t}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </ChartCard>
  );
}
