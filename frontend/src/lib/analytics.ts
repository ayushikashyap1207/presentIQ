import type { ProgressReport, Session, SessionMetrics } from "@/types";

export function isMeasured(v: number | null | undefined): v is number {
  return typeof v === "number" && !Number.isNaN(v) && v >= 0;
}

export function avgMetrics(sessions: Session[]) {
  const keys: (keyof SessionMetrics)[] = [
    "eyeContact",
    "wpm",
    "fillerWords",
    "pitchVariance",
    "volumeConsistency",
    "postureScore",
    "headStability",
  ];
  const result: Record<string, number | null> = {};
  for (const key of keys) {
    const values = sessions
      .map((s) => s.metrics[key])
      .filter((v): v is number => typeof v === "number" && !Number.isNaN(v) && v >= 0);
    result[key] = values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
  }
  const scores = sessions.map((s) => s.overallScore).filter((v) => v > 0);
  return {
    eyeContact: result.eyeContact,
    wpm: result.wpm,
    fillerWords: result.fillerWords,
    pitchVariance: result.pitchVariance,
    volumeConsistency: result.volumeConsistency,
    postureScore: result.postureScore,
    headStability: result.headStability,
    overall: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
  };
}

export function filterSessionsByDays(sessions: Session[], days: number | null): Session[] {
  if (days === null) return sessions;
  const cutoff = Date.now() - days * 86400000;
  return sessions.filter((s) => new Date(s.date).getTime() >= cutoff);
}

export function filterHistoryByDays<T extends { date: string }>(history: T[], days: number | null): T[] {
  if (days === null) return history;
  const cutoff = Date.now() - days * 86400000;
  return history.filter((h) => new Date(h.date).getTime() >= cutoff);
}

export function sortSessionsChronologically(sessions: Session[]): Session[] {
  return [...sessions].sort((a, b) => +new Date(a.date) - +new Date(b.date));
}

export function latestSession(sessions: Session[]): Session | null {
  if (!sessions.length) return null;
  return sortSessionsChronologically(sessions)[sessions.length - 1];
}

export function previousSession(sessions: Session[], currentId: string): Session | null {
  const chronological = sortSessionsChronologically(sessions);
  const idx = chronological.findIndex((s) => s.id === currentId);
  if (idx <= 0) return null;
  for (let i = idx - 1; i >= 0; i--) {
    if (chronological[i].analysis && chronological[i].overallScore > 0) return chronological[i];
  }
  return chronological[idx - 1] ?? null;
}

export function fmtHours(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function sessionMetricValue(session: Session, key: string): number | null {
  const m = session.metrics;
  switch (key) {
    case "eye_contact_percentage":
      return m.eyeContact;
    case "posture_score":
      return m.postureScore;
    case "head_stability_score":
      return m.headStability;
    case "fidget_score":
      return m.fidgetScore;
    case "pitch_variance":
      return m.pitchVariance;
    case "volume_consistency":
      return m.volumeConsistency;
    case "average_wpm":
      return m.wpm;
    case "filler_words_count":
      return m.fillerWords;
    case "pauses_count":
      return m.pausesCount;
    default:
      return null;
  }
}

export interface PeriodStats {
  sessions: Session[];
  count: number;
  totalSeconds: number;
  avgScore: number | null;
  bestScore: number | null;
  bestSession: Session | null;
  overall: number | null;
  categories: Record<string, number | null>;
  recurringGaps: { label: string; count: number; fix: string | null; drill: string | null; latestStatus: string }[];
  strengths: { label: string; count: number }[];
  recommended: { label: string; fix: string | null; drill: string | null; reason: string } | null;
  comparison: {
    previousCount: number;
    scoreDelta: number | null;
    sessionsDelta: number;
  };
}

export function buildPeriodStats(sessions: Session[], days: number): PeriodStats {
  const now = Date.now();
  const periodMs = days * 86400000;
  const current = sessions.filter((s) => {
    const t = new Date(s.date).getTime();
    return t >= now - periodMs;
  });
  const previous = sessions.filter((s) => {
    const t = new Date(s.date).getTime();
    return t >= now - periodMs * 2 && t < now - periodMs;
  });

  const scored = current.filter((s) => s.overallScore > 0);
  const avgScore = scored.length
    ? Math.round(scored.reduce((a, s) => a + s.overallScore, 0) / scored.length)
    : null;
  const bestSession = scored.length
    ? scored.reduce((best, s) => (s.overallScore > best.overallScore ? s : best), scored[0])
    : null;
  const prevScored = previous.filter((s) => s.overallScore > 0);
  const prevAvg = prevScored.length
    ? Math.round(prevScored.reduce((a, s) => a + s.overallScore, 0) / prevScored.length)
    : null;

  const categoryBuckets: Record<string, number[]> = {};
  for (const s of current) {
    for (const [key, cat] of Object.entries(s.analysis?.category_scores || {})) {
      if (cat.score !== null && cat.score !== undefined) {
        (categoryBuckets[key] ||= []).push(cat.score);
      }
    }
  }
  const categories: Record<string, number | null> = {};
  for (const [key, values] of Object.entries(categoryBuckets)) {
    categories[key] = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  }

  const gapCounts: Record<
    string,
    { label: string; count: number; fix: string | null; drill: string | null; latestStatus: string; latestScore: number }
  > = {};
  const strengthCounts: Record<string, { label: string; count: number }> = {};
  const chronologicalCurrent = sortSessionsChronologically(current);
  for (const s of chronologicalCurrent) {
    for (const gap of s.analysis?.gaps || []) {
      if (gap.status === "not_measured") continue;
      const entry = (gapCounts[gap.metric] ||= {
        label: gap.label,
        count: 0,
        fix: gap.fix,
        drill: gap.drill,
        latestStatus: gap.status,
        latestScore: gap.score ?? 100,
      });
      if (gap.status === "needs_work" || gap.status === "critical") entry.count += 1;
      entry.fix = gap.fix ?? entry.fix;
      entry.drill = gap.drill ?? entry.drill;
      entry.latestStatus = gap.status;
      entry.latestScore = gap.score ?? entry.latestScore;
      if (gap.status === "strong") {
        const strength = (strengthCounts[gap.metric] ||= { label: gap.label, count: 0 });
        strength.count += 1;
      }
    }
  }

  const latestPeriodSession = chronologicalCurrent[chronologicalCurrent.length - 1] ?? null;
  const activeGaps = Object.values(gapCounts)
    .filter((g) => g.count > 0 && (g.latestStatus === "needs_work" || g.latestStatus === "critical"))
    .sort((a, b) => b.count - a.count || a.latestScore - b.latestScore);

  let recommended: PeriodStats["recommended"] = null;
  const latestPriority = latestPeriodSession?.analysis?.priority_fixes?.find(
    (g) => g.status === "needs_work" || g.status === "critical" || g.status === "on_track",
  );
  if (latestPriority) {
    recommended = {
      label: latestPriority.label,
      fix: latestPriority.fix,
      drill: latestPriority.drill,
      reason: "Top priority in your latest session",
    };
  } else if (activeGaps[0]) {
    recommended = {
      label: activeGaps[0].label,
      fix: activeGaps[0].fix,
      drill: activeGaps[0].drill,
      reason: `Flagged in ${activeGaps[0].count} session${activeGaps[0].count === 1 ? "" : "s"}`,
    };
  }

  return {
    sessions: current,
    count: current.length,
    totalSeconds: current.reduce((a, s) => a + s.duration, 0),
    avgScore,
    bestScore: bestSession?.overallScore ?? null,
    bestSession,
    overall: avgScore,
    categories,
    recurringGaps: activeGaps,
    strengths: Object.values(strengthCounts).sort((a, b) => b.count - a.count),
    recommended,
    comparison: {
      previousCount: previous.length,
      scoreDelta: avgScore !== null && prevAvg !== null ? avgScore - prevAvg : null,
      sessionsDelta: current.length - previous.length,
    },
  };
}

export function buildProfileStats(sessions: Session[], progress: ProgressReport | null) {
  const chronological = sortSessionsChronologically(sessions);
  const avg = avgMetrics(sessions);
  const totalSeconds = sessions.reduce((a, s) => a + s.duration, 0);
  const scored = sessions.filter((s) => s.overallScore > 0);
  const best = scored.length ? Math.max(...scored.map((s) => s.overallScore)) : 0;

  // Practice streak: consecutive days up to today with at least one session.
  const dayKeys = new Set(chronological.map((s) => new Date(s.date).toDateString()));
  let streak = 0;
  const cursor = new Date();
  if (!dayKeys.has(cursor.toDateString())) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (dayKeys.has(cursor.toDateString())) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const metricByKey = new Map((progress?.metrics || []).map((m) => [m.metric, m]));
  const filler = metricByKey.get("filler_words_count");
  const eye = metricByKey.get("eye_contact_percentage");
  const pace = metricByKey.get("average_wpm");

  const badges = [
    {
      id: "first",
      label: "First Session",
      icon: "Sparkles",
      description: "Recorded your first practice session",
      earned: sessions.length >= 1,
    },
    {
      id: "five",
      label: "5 Sessions",
      icon: "Flame",
      description: "Completed five practice sessions",
      earned: sessions.length >= 5,
    },
    {
      id: "filler",
      label: "Filler Slayer",
      icon: "Zap",
      description: "Reduced filler words vs your first session",
      earned: !!filler && filler.direction === "improving" && filler.score_change >= 3,
    },
    {
      id: "eye",
      label: "Lens Focus",
      icon: "Eye",
      description: "Latest eye contact is in the strong range (≥85%)",
      earned: !!eye && eye.score_current >= 85,
    },
    {
      id: "pace",
      label: "Steady Pace",
      icon: "Mic",
      description: "Latest speaking pace is inside 120–160 WPM",
      earned: !!pace && pace.status === "strong",
    },
    {
      id: "improved",
      label: "Momentum",
      icon: "TrendingUp",
      description: "Overall score improved across sessions",
      earned: !!progress && progress.overall.direction === "improving",
    },
  ];

  return {
    totalSeconds,
    avg,
    best,
    streak,
    badges,
    chronological,
  };
}
