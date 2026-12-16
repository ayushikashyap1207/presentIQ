import type {
  AnalyticsResponse,
  AuthUser,
  ChatAnswer,
  ChatMessage,
  ContentScore,
  ContentSummary,
  Persona,
  Session,
  SessionAnalysis,
  SessionComparison,
  SessionMetrics,
  TimelineEvent,
  Turn,
  TurnSubmitResult,
} from "@/types";

declare global {
  interface Window {
    __PRESENTIQ_CONFIG__?: {
      apiUrl?: string;
    };
  }
}

function resolveApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    const runtimeUrl = window.__PRESENTIQ_CONFIG__?.apiUrl;
    if (runtimeUrl && typeof runtimeUrl === "string") {
      return runtimeUrl.replace(/\/+$/, "");
    }
  }
  return (
    (typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_API_URL) ||
    "http://localhost:8000"
  );
}

export const API_BASE_URL = resolveApiBaseUrl();

const TOKEN_KEY = "presentiq.token";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

function notifyUnauthorized() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("presentiq:unauthorized"));
  }
}

function extractDetail(body: any): string {
  if (!body) return "";
  if (typeof body === "string") return body;
  if (typeof body.detail === "string") return body.detail;
  if (Array.isArray(body.detail)) {
    return body.detail.map((d: any) => d.msg ?? JSON.stringify(d)).join(", ");
  }
  return body.message ?? "";
}

interface RequestOptions extends RequestInit {
  auth?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { auth = true, headers, ...rest } = options;
  const finalHeaders = new Headers(headers || {});
  const token = getToken();

  if (auth && token) {
    finalHeaders.set("Authorization", `Bearer ${token}`);
  }
  if (rest.body && !(rest.body instanceof FormData) && !finalHeaders.has("Content-Type")) {
    finalHeaders.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      headers: finalHeaders,
    });
  } catch (err) {
    throw new ApiError("Could not reach the PresentIQ server. Is the backend running on port 8000?", 0);
  }

  if (response.status === 401) {
    if (auth) {
      setToken(null);
      notifyUnauthorized();
    }
    let body: any = null;
    try {
      body = await response.json();
    } catch {}
    throw new ApiError(extractDetail(body) || "Your session has expired. Please sign in again.", 401);
  }

  if (!response.ok) {
    let body: any = null;
    try {
      body = await response.json();
    } catch {}
    throw new ApiError(extractDetail(body) || `Request failed (${response.status})`, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

// -------------------- AUTH --------------------

export async function checkBackendHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE_URL}/health`);
    return res.ok;
  } catch {
    return false;
  }
}

export async function registerUser(payload: {
  email: string;
  full_name: string;
  password: string;
}): Promise<AuthUser> {
  return request<AuthUser>("/auth/register", {
    method: "POST",
    auth: false,
    body: JSON.stringify(payload),
  });
}

export async function loginUser(email: string, password: string): Promise<string> {
  const form = new URLSearchParams();
  form.set("username", email);
  form.set("password", password);
  const data = await request<{ access_token: string }>("/auth/login", {
    method: "POST",
    auth: false,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  return data.access_token;
}

export async function getMe(): Promise<AuthUser> {
  return request<AuthUser>("/auth/me");
}

export async function updateMe(payload: { full_name?: string; password?: string }): Promise<AuthUser> {
  return request<AuthUser>("/auth/me", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function deleteAccount(password: string): Promise<void> {
  return request<void>("/auth/me", {
    method: "DELETE",
    body: JSON.stringify({ password }),
  });
}

export async function exportMyData(): Promise<any> {
  return request<any>("/auth/export");
}

// -------------------- SESSION MAPPING --------------------

const MODE_VALUES = ["interview", "technical", "presentation", "elevator", "roleplay"] as const;

function normalizeMode(mode: any): Session["mode"] {
  return (MODE_VALUES as readonly string[]).includes(mode) ? (mode as Session["mode"]) : "interview";
}

function numOrNull(value: any): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (Number.isNaN(n) || n < 0) return null;
  return n;
}

function fmtClock(secs: number): string {
  const safe = Math.max(0, Math.floor(secs || 0));
  const min = Math.floor(safe / 60);
  const sec = safe % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

export function mapTurn(t: any): Turn {
  return {
    id: t.id,
    sessionId: t.session_id,
    turnIndex: t.turn_index,
    role: t.role,
    text: t.text || "",
    transcript: t.transcript ?? null,
    startSeconds: Number(t.start_seconds) || 0,
    durationSeconds: Number(t.duration_seconds) || 0,
    metrics: t.metrics || {},
    createdAt: t.created_at,
  };
}

export function mapContentScore(c: any): ContentScore {
  return {
    id: c.id,
    sessionId: c.session_id,
    turnId: c.turn_id ?? null,
    dimension: c.dimension,
    dimensionLabel: c.dimension_label,
    score: Number(c.score) || 0,
    evidenceQuote: c.evidence_quote ?? null,
    rationale: c.rationale ?? null,
    model: c.model ?? null,
    promptVersion: c.prompt_version ?? null,
    createdAt: c.created_at,
  };
}

function mapTurnSubmit(data: any): TurnSubmitResult {
  return {
    answerTurn: mapTurn(data.answer_turn),
    nextTurn: mapTurn(data.next_turn),
    contentScores: (data.content_scores || []).map(mapContentScore),
    isComplete: !!data.is_complete,
    userTurns: Number(data.user_turns) || 0,
    maxTurns: Number(data.max_turns) || 0,
    sessionStatus: data.session_status,
  };
}

export function mapBackendSessionToFrontend(s: any): Session {
  const m = s.metrics || {};
  const metrics: SessionMetrics = {
    eyeContact: numOrNull(m.eye_contact_percentage),
    wpm: numOrNull(m.average_wpm),
    fillerWords: numOrNull(m.filler_words_count),
    pitchVariance: numOrNull(m.pitch_variance),
    volumeConsistency: numOrNull(m.volume_consistency),
    postureScore: numOrNull(m.posture_score),
    headStability: numOrNull(m.head_stability_score),
    fidgetScore: numOrNull(m.fidget_score),
    pausesCount: numOrNull(m.pauses_count),
    pitchLabel: m.pitch_label || undefined,
  };

  const timeline: TimelineEvent[] = (s.timeline_items || []).map((t: any) => {
    let kind: TimelineEvent["kind"] = "neutral";
    if (t.category === "filler" || t.category === "pause") kind = "warning";
    else if (t.category === "pace" && String(t.observation || "").toLowerCase().includes("quick")) kind = "warning";
    else if (t.category === "pitch") kind = "positive";
    return {
      start: fmtClock(t.start_seconds),
      end: fmtClock(t.end_seconds),
      label: t.observation,
      kind,
      category: t.category,
    };
  });

  const analysis: SessionAnalysis | undefined = s.analysis || undefined;
  const comparison: SessionComparison | null = s.comparison ?? null;
  const turns: Turn[] = (s.turns || []).map(mapTurn);
  const contentScores: ContentScore[] = (s.content_scores || []).map(mapContentScore);
  const contentSummary: ContentSummary | null = s.content_summary ?? null;

  return {
    id: s.id,
    title: s.title || "Practice session",
    date: s.created_at,
    mode: normalizeMode(s.mode),
    status: s.status || "created",
    duration: Number(s.duration_seconds) || 0,
    overallScore:
      typeof s.overall_score === "number" && s.overall_score > 0
        ? s.overall_score
        : analysis?.overall_score ?? 0,
    metrics,
    strengths: s.feedback?.strengths ?? [],
    improvements: s.feedback?.areas_to_improve ?? [],
    suggestions: s.feedback?.suggestions ?? [],
    exercises: s.feedback?.exercises ?? [],
    summary: s.feedback?.summary ?? null,
    transcript: s.transcript_text ?? null,
    sources: Array.isArray(s.sources) ? s.sources : [],
    timeline,
    analysis,
    comparison: comparison ?? null,
    personaId: s.persona_id ?? null,
    personaName: s.persona_name ?? null,
    roleplay: !!s.roleplay,
    turns,
    contentScores,
    contentSummary,
  };
}

// -------------------- SESSIONS --------------------

export async function createSession(
  title: string,
  mode: string,
  durationSeconds = 0,
): Promise<any> {
  return request<any>("/session", {
    method: "POST",
    body: JSON.stringify({ title, mode, duration_seconds: durationSeconds }),
  });
}

export async function uploadAudio(sessionId: string, audioBlob: Blob): Promise<any> {
  const formData = new FormData();
  const isWav = audioBlob.type.includes("wav");
  const ext = isWav ? "wav" : "webm";
  formData.append("file", audioBlob, `recording.${ext}`);
  return request<any>(`/session/${sessionId}/upload-audio`, {
    method: "POST",
    body: formData,
  });
}

export async function transcribeSession(sessionId: string): Promise<any> {
  return request<any>(`/session/${sessionId}/transcribe`, { method: "POST" });
}

export async function analyzeMetrics(sessionId: string, visualMetrics: Record<string, number>): Promise<any> {
  return request<any>(`/session/${sessionId}/analyze-metrics`, {
    method: "POST",
    body: JSON.stringify(visualMetrics),
  });
}

export async function generateFeedback(sessionId: string): Promise<any> {
  return request<any>(`/session/${sessionId}/generate-feedback`, { method: "POST" });
}

export async function getSessions(): Promise<Session[]> {
  const data = await request<any[]>("/session");
  return (data || []).map(mapBackendSessionToFrontend);
}

export async function getSession(id: string): Promise<Session> {
  const data = await request<any>(`/session/${id}`);
  return mapBackendSessionToFrontend(data);
}

export async function deleteSession(id: string): Promise<void> {
  return request<void>(`/session/${id}`, { method: "DELETE" });
}

export async function getAnalytics(): Promise<AnalyticsResponse> {
  return request<AnalyticsResponse>("/analytics");
}


// -------------------- ROLEPLAY --------------------

export async function getPersonas(): Promise<Persona[]> {
  return request<Persona[]>("/personas");
}

export async function createRoleplaySession(persona: Persona): Promise<any> {
  return request<any>("/session", {
    method: "POST",
    body: JSON.stringify({
      title: `Roleplay with ${persona.name}`,
      mode: "roleplay",
      persona_id: persona.id,
      duration_seconds: 0,
    }),
  });
}

export async function getTurns(sessionId: string): Promise<Turn[]> {
  const data = await request<any[]>(`/session/${sessionId}/turns`);
  return (data || []).map(mapTurn);
}

export async function submitTurn(
  sessionId: string,
  payload: {
    audioBlob?: Blob | null;
    text?: string;
    visualMetrics?: Record<string, number>;
    startSeconds?: number;
  },
): Promise<TurnSubmitResult> {
  const formData = new FormData();
  if (payload.audioBlob && payload.audioBlob.size > 0) {
    const isWav = payload.audioBlob.type.includes("wav");
    formData.append("file", payload.audioBlob, `answer.${isWav ? "wav" : "webm"}`);
  }
  if (payload.text) formData.append("text", payload.text);
  formData.append("visual_metrics", JSON.stringify(payload.visualMetrics || {}));
  formData.append("start_seconds", String(payload.startSeconds ?? 0));
  const data = await request<any>(`/session/${sessionId}/turn`, {
    method: "POST",
    body: formData,
  });
  return mapTurnSubmit(data);
}

export async function completeRoleplaySession(sessionId: string): Promise<any> {
  return request<any>(`/session/${sessionId}/complete`, { method: "POST" });
}

export async function getChatMessages(sessionId: string): Promise<ChatMessage[]> {
  const data = await request<any[]>(`/session/${sessionId}/chat`);
  return (data || []).map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    citations: m.citations || [],
    createdAt: m.created_at,
  }));
}

export async function sendChatMessage(sessionId: string, message: string): Promise<ChatAnswer> {
  return request<ChatAnswer>(`/session/${sessionId}/chat`, {
    method: "POST",
    body: JSON.stringify({ message }),
  });
}


// -------------------- RAG KNOWLEDGE Q&A --------------------

export interface KnowledgeAnswer {
  answer: string;
  sources: string[];
  chunks_used: number;
}

export async function askCoach(
  question: string,
  metrics?: Record<string, number>,
): Promise<KnowledgeAnswer> {
  return request<KnowledgeAnswer>("/api/v1/ask", {
    method: "POST",
    body: JSON.stringify({ question, metrics }),
  });
}
