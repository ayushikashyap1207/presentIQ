import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowRight, CheckCircle2, Clock, Keyboard, Loader2, Mic, RefreshCw,
  Send, Sparkles, Square, Target, Users, Volume2, VolumeX, WifiOff,
} from "lucide-react";
import type { ContentScore, Persona, Turn, TurnSubmitResult } from "@/types";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/common/empty-state";
import { useSessionStore } from "@/store";
import {
  completeRoleplaySession, createRoleplaySession, getPersonas, getTurns, submitTurn,
} from "@/lib/api";
import { useRecorder } from "@/hooks/useRecorder";
import { blobToWav } from "@/lib/audio";
import { fmtDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/roleplay")({
  head: () => ({
    meta: [
      { title: "Roleplay · PresentIQ" },
      { name: "description", content: "Practise a realistic workplace conversation with an AI persona and get rubric-based content scores plus delivery feedback." },
    ],
  }),
  component: RoleplayPage,
});

const ACCENT: Record<string, string> = {
  violet: "[background-image:var(--gradient-violet)]",
  cyan: "[background-image:var(--gradient-cyan)]",
  warning: "[background-image:var(--gradient-warning)]",
  primary: "[background-image:var(--gradient-primary)]",
};

type Phase = "idle" | "recording" | "processing";

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() || "")
    .join("");
}

function RoleplayPage() {
  const navigate = useNavigate();
  const refreshSessions = useSessionStore((s) => s.refresh);
  const { startRecording, stopRecording } = useRecorder({ requestVideo: false });

  const [personas, setPersonas] = useState<Persona[]>([]);
  const [loadingPersonas, setLoadingPersonas] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [persona, setPersona] = useState<Persona | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [scoreMap, setScoreMap] = useState<Record<string, ContentScore[]>>({});
  const [maxTurns, setMaxTurns] = useState(4);
  const [userTurns, setUserTurns] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [starting, setStarting] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [showTextInput, setShowTextInput] = useState(false);
  const [textAnswer, setTextAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [handsFree, setHandsFree] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  const turnStartRef = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const handsFreeRef = useRef(false);
  const ttsEnabledRef = useRef(true);
  const autoStartPendingRef = useRef(false);
  const phaseRef = useRef<Phase>("idle");
  const completedRef = useRef(false);
  const startAnswerRef = useRef<() => void>(() => {});

  handsFreeRef.current = handsFree;
  ttsEnabledRef.current = ttsEnabled;
  phaseRef.current = phase;
  completedRef.current = completed;

  useEffect(() => {
    if (!handsFree || !ttsEnabled) autoStartPendingRef.current = false;
  }, [handsFree, ttsEnabled]);

  const loadPersonas = async () => {
    setLoadingPersonas(true);
    setLoadError(null);
    try {
      const data = await getPersonas();
      setPersonas(data);
      setSelectedId((prev) => prev || data[0]?.id || null);
    } catch (e: any) {
      setLoadError(e?.message || "Could not load roleplay personas.");
    } finally {
      setLoadingPersonas(false);
    }
  };

  useEffect(() => {
    loadPersonas();
  }, []);

  useEffect(() => {
    if (phase !== "recording") return;
    const timer = window.setInterval(() => setElapsed((v) => v + 1), 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, phase]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const speak = (text: string, allowAutoListen = true) => {
    if (
      !ttsEnabledRef.current ||
      typeof window === "undefined" ||
      !("speechSynthesis" in window)
    ) {
      return;
    }
    window.speechSynthesis.cancel();
    autoStartPendingRef.current = allowAutoListen && handsFreeRef.current;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.onstart = () => setSpeaking(true);
    const finish = () => {
      setSpeaking(false);
      if (autoStartPendingRef.current) {
        autoStartPendingRef.current = false;
        // Give React a tick to settle state, then auto-start the mic. Browsers
        // that block this simply show the normal "Record answer" button/error.
        window.setTimeout(() => {
          if (phaseRef.current === "idle" && !completedRef.current) {
            startAnswerRef.current();
          }
        }, 350);
      }
    };
    utterance.onend = finish;
    utterance.onerror = () => {
      autoStartPendingRef.current = false;
      setSpeaking(false);
    };
    window.speechSynthesis.speak(utterance);
  };

  const selectedPersona = personas.find((p) => p.id === selectedId) || personas[0] || null;

  const startRoleplay = async () => {
    if (!selectedPersona || starting) return;
    setStarting(true);
    setError(null);
    try {
      const session = await createRoleplaySession(selectedPersona);
      const opening = await getTurns(session.id);
      setPersona(selectedPersona);
      setSessionId(session.id);
      setTurns(opening);
      setMaxTurns(selectedPersona.max_turns);
      setUserTurns(0);
      setCompleted(false);
      setScoreMap({});
      setPhase("idle");
      setShowTextInput(false);
      const openingText = opening.find((t) => t.role === "persona")?.text;
      if (openingText) speak(openingText);
    } catch (e: any) {
      setError(e?.message || "Could not start the roleplay session.");
    } finally {
      setStarting(false);
    }
  };

  const applyResult = (result: TurnSubmitResult) => {
    setTurns((prev) => {
      const ids = new Set(prev.map((t) => t.id));
      const additions = [result.answerTurn, result.nextTurn].filter((t) => t && !ids.has(t.id));
      return [...prev, ...additions];
    });
    setScoreMap((prev) => {
      const next = { ...prev };
      for (const score of result.contentScores) {
        if (!score.turnId) continue;
        next[score.turnId] = [...(next[score.turnId] || []), score];
      }
      return next;
    });
    setUserTurns(result.userTurns);
    setMaxTurns(result.maxTurns);
    setCompleted(result.isComplete);
    setPhase("idle");
    setElapsed(0);
    setShowTextInput(false);
    setTextAnswer("");
    if (result.nextTurn?.text) speak(result.nextTurn.text, !result.isComplete);
    if (result.isComplete) {
      refreshSessions();
    }
  };

  const startAnswer = async () => {
    if (!sessionId || phase !== "idle" || completed) return;
    setError(null);
    setElapsed(0);
    turnStartRef.current = turns
      .filter((t) => t.role === "user")
      .reduce((end, t) => Math.max(end, t.startSeconds + t.durationSeconds), 0);
    try {
      await startRecording();
      setPhase("recording");
    } catch (e: any) {
      setError(
        e?.name === "NotAllowedError"
          ? "Microphone permission is required. Allow access, or type your answer instead."
          : e?.message || "Could not start the microphone.",
      );
      setPhase("idle");
    }
  };

  startAnswerRef.current = startAnswer;

  const stopAndSubmit = async () => {
    if (!sessionId || phase !== "recording") return;
    setError(null);
    setPhase("processing");
    try {
      const raw = await stopRecording();
      if (!raw || raw.size < 500) {
        throw new Error("That recording was too short. Try again or type your answer.");
      }
      let audioBlob = raw;
      try {
        audioBlob = await blobToWav(raw);
      } catch {
        audioBlob = new Blob([raw], { type: raw.type || "audio/webm" });
      }
      const result = await submitTurn(sessionId, {
        audioBlob,
        startSeconds: turnStartRef.current,
      });
      applyResult(result);
    } catch (e: any) {
      setError(e?.message || "Could not analyse that answer. Try again or type it below.");
      setPhase("idle");
    }
  };

  const submitText = async () => {
    if (!sessionId || !textAnswer.trim() || phase === "processing" || completed) return;
    setError(null);
    setPhase("processing");
    const start = turns
      .filter((t) => t.role === "user")
      .reduce((end, t) => Math.max(end, t.startSeconds + t.durationSeconds), 0);
    try {
      const result = await submitTurn(sessionId, {
        text: textAnswer.trim(),
        startSeconds: start,
      });
      applyResult(result);
    } catch (e: any) {
      setError(e?.message || "Could not score that answer.");
      setPhase("idle");
    }
  };

  const endEarly = async () => {
    if (!sessionId || phase === "processing") return;
    setError(null);
    setPhase("processing");
    try {
      await completeRoleplaySession(sessionId);
      const fresh = await getTurns(sessionId);
      setTurns(fresh);
      setCompleted(true);
      setPhase("idle");
      refreshSessions();
    } catch (e: any) {
      setError(e?.message || "Could not complete the session yet.");
      setPhase("idle");
    }
  };

  const personaScores = useMemo(() => {
    const all = Object.values(scoreMap).flat();
    const dims: Record<string, { label: string; sum: number; count: number }> = {};
    for (const score of all) {
      const entry = (dims[score.dimension] ||= { label: score.dimensionLabel, sum: 0, count: 0 });
      entry.sum += score.score;
      entry.count += 1;
    }
    return Object.entries(dims).map(([key, value]) => ({
      key,
      label: value.label,
      average: value.sum / value.count,
      count: value.count,
    }));
  }, [scoreMap]);

  if (loadingPersonas) {
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <div className="text-center">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
          <p className="mt-3 text-sm text-muted-foreground">Loading roleplay personas…</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <EmptyState
          icon={WifiOff}
          title="Could not load personas"
          description={loadError}
          action={<Button variant="hero" onClick={loadPersonas}><RefreshCw className="h-4 w-4" /> Retry</Button>}
        />
      </div>
    );
  }

  // Persona selection screen
  if (!sessionId || !persona) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <header>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Roleplay</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Practise a real conversation</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Pick a persona with a goal. They will react to what you say turn by turn. Afterwards, PresentIQ scores
            the content against a rubric and combines it with your delivery signals.
          </p>
        </header>

        <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {personas.map((p) => {
            const active = p.id === selectedId;
            return (
              <motion.button
                key={p.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                whileHover={{ y: -3 }}
                onClick={() => setSelectedId(p.id)}
                className={cn(
                  "relative overflow-hidden rounded-3xl border bg-card/60 p-6 text-left shadow-card backdrop-blur transition",
                  active ? "border-primary/60 shadow-glow" : "hover:border-primary/30",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className={cn("grid h-14 w-14 place-items-center rounded-2xl text-lg font-semibold text-primary-foreground shadow-glow", ACCENT[p.accent] || ACCENT.primary)}>
                    {initials(p.name)}
                  </div>
                  <span className="rounded-full border bg-background/40 px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                    {p.max_turns} turns
                  </span>
                </div>
                <h2 className="mt-4 text-lg font-semibold">{p.name}</h2>
                <p className="text-xs font-medium text-primary">{p.role}</p>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{p.description}</p>
                <div className="mt-4 rounded-xl border bg-background/40 p-3">
                  <p className="flex items-start gap-1.5 text-xs leading-relaxed">
                    <Target className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    <span><span className="font-semibold">Goal:</span> {p.goal}</span>
                  </p>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {p.rubric.map((r) => (
                    <span key={r.key} className="rounded-md border bg-background/40 px-2 py-0.5 text-[10px] text-muted-foreground">
                      {r.label}
                    </span>
                  ))}
                </div>
                {active && (
                  <div className="mt-4 flex items-center gap-1.5 text-xs font-medium text-primary">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Selected
                  </div>
                )}
              </motion.button>
            );
          })}
        </div>

        {error && <p className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>}

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card/50 p-4 backdrop-blur">
          <p className="text-xs text-muted-foreground">
            Audio is transcribed privately for each answer. Persona replies are generated from your last answer — no generic question list.
          </p>
          <Button variant="hero" size="lg" disabled={!selectedPersona || starting} onClick={startRoleplay}>
            {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {starting ? "Opening session…" : `Start with ${selectedPersona?.name || "a persona"}`}
          </Button>
        </div>
      </div>
    );
  }

  const personaTurns = turns.filter((t) => t.role === "persona");

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Roleplay session</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold tracking-tight">
            {persona.name}
            <span className="rounded-full border bg-card/60 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {persona.role}
            </span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="glass"
            size="sm"
            onClick={() => {
              setTtsEnabled((v) => !v);
              if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
              setSpeaking(false);
            }}
          >
            {ttsEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            Voice replies {ttsEnabled ? "on" : "off"}
          </Button>
          <Button
            variant={handsFree ? "hero" : "glass"}
            size="sm"
            onClick={() => setHandsFree((v) => !v)}
            title="Automatically start recording after the persona finishes speaking (browser permission may be required)"
          >
            {handsFree ? "Hands-free on" : "Hands-free off"}
          </Button>
          {!completed && (
            <Button variant="ghost" size="sm" onClick={endEarly} disabled={phase === "processing" || userTurns === 0}>
              End & assess
            </Button>
          )}
        </div>
      </header>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="flex min-h-[600px] flex-col rounded-3xl border bg-card/50 shadow-card backdrop-blur">
          {/* Persona goal strip */}
          <div className="border-b px-5 py-3 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Goal:</span> {persona.goal}
          </div>

          {/* Conversation */}
          <div className="flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6" style={{ maxHeight: "62vh" }}>
            {turns.map((turn) => {
              const isPersona = turn.role === "persona";
              const scores = scoreMap[turn.id] || [];
              return (
                <motion.div
                  key={turn.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={cn("flex gap-3", !isPersona && "flex-row-reverse")}
                >
                  <div
                    className={cn(
                      "grid h-9 w-9 shrink-0 place-items-center rounded-xl text-xs font-semibold text-primary-foreground",
                      isPersona ? (ACCENT[persona.accent] || ACCENT.primary) : "[background-image:var(--gradient-indigo)]",
                    )}
                  >
                    {isPersona ? initials(persona.name) : "You"}
                  </div>
                  <div className={cn("max-w-[82%]", !isPersona && "text-right")}>
                    <div
                      className={cn(
                        "rounded-2xl border px-4 py-3 text-sm leading-relaxed",
                        isPersona ? "bg-background/60" : "bg-primary/10",
                      )}
                    >
                      {turn.text}
                    </div>
                    <div className={cn("mt-1 flex items-center gap-2 text-[10px] text-muted-foreground", !isPersona && "justify-end")}>
                      {isPersona ? persona.role : `Your answer · ${fmtDuration(Math.round(turn.durationSeconds))}`}
                      {isPersona && turn.turnIndex > 0 && (
                        <button
                          onClick={() => speak(turn.text)}
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <Volume2 className="h-3 w-3" /> play
                        </button>
                      )}
                    </div>
                    {scores.length > 0 && (
                      <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                        {scores.map((score) => (
                          <span
                            key={score.id}
                            className="rounded-lg border bg-card/70 px-2 py-1 text-[10px]"
                            title={score.rationale || score.evidenceQuote || ""}
                          >
                            {score.dimensionLabel}: <span className="font-semibold">{score.score}/5</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}

            {phase === "recording" && (
              <div className="flex items-center gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3">
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-destructive" />
                <p className="text-sm">Recording your answer… <span className="font-mono tabular-nums">{fmtDuration(elapsed)}</span></p>
              </div>
            )}

            {phase === "processing" && !completed && (
              <div className="flex items-center gap-3 rounded-2xl border bg-background/40 px-4 py-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                Transcribing, scoring the content and preparing the next turn…
              </div>
            )}

            {completed && (
              <div className="rounded-2xl border border-[color:var(--success)]/30 bg-[color:var(--success)]/5 p-5">
                <div className="flex items-center gap-2 text-[color:var(--success)]">
                  <CheckCircle2 className="h-4 w-4" />
                  <p className="text-sm font-semibold">Conversation complete</p>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Your content rubric and delivery signals have been combined into the session assessment.
                </p>
                <Button variant="hero" className="mt-4" onClick={() => navigate({ to: "/sessions/$id", params: { id: sessionId } })}>
                  View full assessment <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Composer */}
          <div className="border-t p-4 sm:p-5">
            {error && (
              <p className="mb-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>
            )}
            {completed ? (
              <Button variant="hero" className="w-full" onClick={() => navigate({ to: "/sessions/$id", params: { id: sessionId } })}>
                Open assessment report <ArrowRight className="h-4 w-4" />
              </Button>
            ) : showTextInput ? (
              <div className="space-y-2">
                <Textarea
                  value={textAnswer}
                  onChange={(e) => setTextAnswer(e.target.value)}
                  placeholder="Type your answer. The rubric judge will score it the same way as speech."
                  rows={4}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submitText();
                  }}
                />
                <div className="flex flex-wrap justify-between gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setShowTextInput(false)} disabled={phase === "processing"}>
                    <Mic className="h-3.5 w-3.5" /> Use microphone
                  </Button>
                  <Button variant="hero" size="sm" onClick={submitText} disabled={!textAnswer.trim() || phase === "processing"}>
                    {phase === "processing" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                    Submit answer
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {phase === "recording" ? (
                    <Button variant="danger" size="lg" onClick={stopAndSubmit}>
                      <Square className="h-4 w-4" /> Stop & score
                    </Button>
                  ) : (
                    <Button variant="hero" size="lg" onClick={startAnswer} disabled={phase !== "idle"}>
                      <Mic className="h-4 w-4" /> Record answer
                    </Button>
                  )}
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" />
                    Turn {Math.min(userTurns + 1, maxTurns)} of {maxTurns}
                  </span>
                </div>
                <Button variant="glass" size="sm" onClick={() => setShowTextInput(true)} disabled={phase !== "idle"}>
                  <Keyboard className="h-3.5 w-3.5" /> Type instead
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Side panel */}
        <aside className="space-y-3">
          <div className="rounded-2xl border bg-card/60 p-4 shadow-card backdrop-blur">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Session</p>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {completed ? "Complete" : "In progress"}
              </span>
            </div>
            <div className="mt-3 flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              <p className="text-sm font-medium">{persona.name}</p>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{persona.role}</p>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted/60">
              <div
                className="h-full rounded-full [background-image:var(--gradient-primary)]"
                style={{ width: `${Math.min(100, (userTurns / maxTurns) * 100)}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {personaTurns.length} persona turn{personaTurns.length === 1 ? "" : "s"} · {userTurns} of {maxTurns} answers
            </p>
          </div>

          <div className="rounded-2xl border bg-card/60 p-4 shadow-card backdrop-blur">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Rubric preview</p>
            <div className="mt-3 space-y-2.5">
              {persona.rubric.map((dimension) => {
                const aggregate = personaScores.find((s) => s.key === dimension.key);
                const value = aggregate?.average ?? null;
                return (
                  <div key={dimension.key}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium">{dimension.label}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {value === null ? "—" : `${value.toFixed(1)}/5`}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted/60">
                      <div
                        className="h-full rounded-full [background-image:var(--gradient-primary)]"
                        style={{ width: `${value ? (value / 5) * 100 : 0}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{dimension.description}</p>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 border-t pt-3 text-[10px] text-muted-foreground">
              Scores use only your words and evidence — never emotion or personality.
            </p>
          </div>

          <div className="rounded-2xl border bg-card/60 p-4 text-xs leading-relaxed text-muted-foreground shadow-card backdrop-blur">
            <p className="font-medium text-foreground">How the loop works</p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4">
              <li>The persona asks one question.</li>
              <li>You answer with audio or text.</li>
              <li>The answer is transcribed, rubric-scored and used for the next question.</li>
              <li>After the final turn, content and delivery are combined into one report.</li>
            </ol>
            {handsFree && ttsEnabled && (
              <p className="mt-2 text-[10px] text-muted-foreground">
                Hands-free is on: recording starts after the persona finishes speaking. If your browser blocks auto-start, press Record answer.
              </p>
            )}
            {speaking && <p className="mt-2 text-primary">Speaking…</p>}
          </div>

          <Button asChild variant="ghost" size="sm" className="w-full">
            <Link to="/sessions">Back to sessions</Link>
          </Button>
        </aside>
      </div>
    </div>
  );
}
