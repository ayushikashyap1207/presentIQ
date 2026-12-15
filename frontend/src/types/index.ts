export type SessionMode =
  | "interview"
  | "technical"
  | "presentation"
  | "elevator"
  | "roleplay";

export type MetricStatus = "strong" | "on_track" | "needs_work" | "critical" | "not_measured";
export type Severity = "high" | "medium" | "low" | "none";
export type TrendDirection = "improved" | "declined" | "stable";
export type ProgressDirection = "improving" | "declining" | "stable";

export interface SessionMetrics {
  eyeContact: number | null; // %
  wpm: number | null;
  fillerWords: number | null;
  pitchVariance: number | null; // 0-100
  volumeConsistency: number | null; // 0-100
  postureScore: number | null; // 0-100
  headStability: number | null; // 0-100
  fidgetScore: number | null; // lower is better
  pausesCount: number | null;
  pitchLabel?: string;
}

export interface TimelineEvent {
  start: string; // "00:00"
  end: string;
  label: string;
  kind: "positive" | "neutral" | "warning";
  category?: string;
}

export interface GapItem {
  metric: string;
  label: string;
  category: "presence" | "voice" | "fluency" | string;
  unit: string;
  current: number | null;
  current_display: string;
  target: string;
  target_short: string;
  score: number | null;
  gap_points?: number;
  weight: number;
  status: MetricStatus;
  status_label: string;
  severity: Severity;
  higher_is_better: boolean;
  insight: string;
  fix: string | null;
  drill: string | null;
  priority: number;
}

export interface CategoryScore {
  key: string;
  label: string;
  description: string;
  score: number | null;
  status: MetricStatus;
}

export interface SessionAnalysis {
  overall_score: number;
  overall_score_exact: number;
  overall_status: MetricStatus;
  grade: string;
  measured_metrics: number;
  total_metrics: number;
  category_scores: Record<string, CategoryScore>;
  gaps: GapItem[];
  priority_fixes: GapItem[];
  strengths: GapItem[];
  summary: string;
}

export interface MetricDelta {
  metric: string;
  label: string;
  unit: string;
  current: number | null;
  current_display: string;
  previous: number | null;
  previous_display: string;
  raw_delta: number | null;
  score_current: number;
  score_previous: number;
  score_delta: number;
  direction: TrendDirection;
}

export interface SessionComparison {
  previous_session_id: string | null;
  previous_date: string | null;
  overall_current: number;
  overall_previous: number;
  overall_delta: number;
  overall_direction: TrendDirection;
  metrics: MetricDelta[];
  categories: Record<string, { label: string; current: number; previous: number; delta: number; direction: TrendDirection }>;
}

export interface PersonaRubric {
  key: string;
  label: string;
  description: string;
}

export interface Persona {
  id: string;
  name: string;
  role: string;
  accent: string;
  description: string;
  goal: string;
  opening_question: string;
  max_turns: number;
  rubric: PersonaRubric[];
}

export interface Turn {
  id: string;
  sessionId: string;
  turnIndex: number;
  role: "persona" | "user" | string;
  text: string;
  transcript: string | null;
  startSeconds: number;
  durationSeconds: number;
  metrics: Record<string, number | string | null | undefined>;
  createdAt: string;
}

export interface ContentScore {
  id: string;
  sessionId: string;
  turnId: string | null;
  dimension: string;
  dimensionLabel: string;
  score: number;
  evidenceQuote: string | null;
  rationale: string | null;
  model: string | null;
  promptVersion: string | null;
  createdAt: string;
}

export interface ContentSummary {
  dimensions: Record<
    string,
    { key: string; label: string; average: number; count: number; best: number }
  >;
  overall_average: number;
}

export interface ChatCitation {
  turn_index: number;
  start: number;
  end: number;
  quote: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "coach" | string;
  content: string;
  citations: ChatCitation[];
  createdAt: string;
}

export interface ChatAnswer {
  answer: string;
  citations: ChatCitation[];
  model?: string | null;
}

export interface TurnSubmitResult {
  answerTurn: Turn;
  nextTurn: Turn;
  contentScores: ContentScore[];
  isComplete: boolean;
  userTurns: number;
  maxTurns: number;
  sessionStatus: string;
}

export interface Session {
  id: string;
  title: string;
  date: string; // ISO
  mode: SessionMode;
  status: string;
  duration: number; // seconds
  overallScore: number; // 0-100 backend-computed
  metrics: SessionMetrics;
  strengths: string[];
  improvements: string[];
  suggestions: string[];
  exercises: string[];
  summary?: string | null;
  transcript?: string | null;
  sources?: string[];
  timeline: TimelineEvent[];
  analysis?: SessionAnalysis;
  comparison?: SessionComparison | null;
  personaId?: string | null;
  personaName?: string | null;
  roleplay?: boolean;
  turns: Turn[];
  contentScores: ContentScore[];
  contentSummary?: ContentSummary | null;
}

export interface AuthUser {
  id: string;
  email: string;
  full_name: string | null;
  is_active: boolean;
  created_at: string;
}

export interface User {
  name: string;
  email: string;
  avatarUrl?: string;
  joinedAt: string;
  badges: { id: string; label: string; icon: string; description?: string; earned?: boolean }[];
}

export interface ProgressMetric {
  metric: string;
  label: string;
  category: string;
  unit: string;
  target: string;
  target_short: string;
  higher_is_better: boolean;
  current: number;
  current_display: string;
  first: number;
  first_display: string;
  average: number;
  best: number;
  score_current: number;
  score_first: number;
  score_average: number;
  score_change: number;
  recent_change: number;
  direction: ProgressDirection;
  status: MetricStatus;
  data_points: number;
  history: { date: string; label: string; value: number; score: number; session_id: string }[];
}

export interface ProgressReport {
  sessions_analyzed: number;
  sessions_with_feedback?: number;
  total_practice_seconds: number;
  has_enough_data: boolean;
  has_baseline: boolean;
  overall: {
    first: number | null;
    latest: number | null;
    average: number | null;
    best: number | null;
    change: number;
    change_pct: number;
    direction: ProgressDirection;
  };
  categories: Record<
    string,
    {
      key: string;
      label: string;
      description: string;
      current: number | null;
      first: number | null;
      average: number | null;
      change: number;
      direction: ProgressDirection;
    }
  >;
  metrics: ProgressMetric[];
  score_history: { id: string; date: string; label: string; score: number; mode: SessionMode; title: string }[];
  recurring_gaps: {
    metric: string;
    label: string;
    category: string;
    count: number;
    sessions_considered: number;
    average_score: number;
    latest_score: number;
    latest_status: MetricStatus;
    fix: string | null;
    drill: string | null;
    target: string;
  }[];
  strengths: { metric: string; label: string; count: number }[];
  summary: string;
}

export interface AnalyticsResponse {
  message: string;
  trends: Record<string, any>;
  summary: string;
  progress: ProgressReport;
  progress_summary?: string;
}
