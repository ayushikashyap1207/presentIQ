import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Camera, CameraOff, Mic, MicOff, Pause, Play, Square, Trash2,
  CircleDot, Eye, Gauge, Activity, ShieldCheck, Volume2, Music2,
  Briefcase, ChevronRight, ChevronLeft, HelpCircle, Loader2, CheckCircle2, AlertTriangle, RefreshCw, ArrowRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { JOB_QUESTIONS, MODES } from "@/constants";
import { useRecordingStore, useSessionStore } from "@/store";
import { fmtDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CircularProgress } from "@/components/common/circular-progress";
import type { SessionMode } from "@/types";
import {
  analyzeMetrics, createSession, generateFeedback, getAnalytics, getSessions,
  transcribeSession, uploadAudio,
} from "@/lib/api";
import { useRecorder } from "@/hooks/useRecorder";
import { useVisionTracker } from "@/hooks/useVisionTracker";
import { useSpeechRecognition } from "@/hooks/useSpeechRecognition";
import { blobToWav } from "@/lib/audio";

export const Route = createFileRoute("/recorder")({
  head: () => ({
    meta: [
      { title: "Recorder · PresentIQ" },
      { name: "description", content: "Record a practice session with on-device presence tracking and private server-side speech analysis." },
    ],
  }),
  component: Recorder,
});

type PipelineStep = {
  id: string;
  label: string;
  detail: string;
  status: "pending" | "active" | "done" | "error";
};

const INITIAL_STEPS: PipelineStep[] = [
  { id: "prepare", label: "Preparing audio", detail: "Converting your recording to a clean WAV file", status: "pending" },
  { id: "create", label: "Creating private session", detail: "Scoping the session to your account", status: "pending" },
  { id: "upload", label: "Uploading recording", detail: "Sending encrypted over your account session", status: "pending" },
  { id: "transcribe", label: "Transcribing speech", detail: "Word-level timestamps with faster-whisper", status: "pending" },
  { id: "analyze", label: "Analysing delivery signals", detail: "Pitch, volume, pace, fillers, pauses + presence", status: "pending" },
  { id: "feedback", label: "Building coaching plan", detail: "Gap scores, adjustments, and drills", status: "pending" },
  { id: "done", label: "Opening report", detail: "Loading your gap analysis", status: "pending" },
];

function Recorder() {
  const navigate = useNavigate();
  const { status, mode, elapsed, setMode, start, pause, resume, stop, reset, tick } = useRecordingStore();
  const refresh = useSessionStore((s) => s.refresh);

  const videoRef = useRef<HTMLVideoElement>(null);
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [jobProfile, setJobProfile] = useState<string>("Software Engineer");
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState<number>(0);

  const [processing, setProcessing] = useState(false);
  const [steps, setSteps] = useState<PipelineStep[]>(INITIAL_STEPS);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [pendingRetry, setPendingRetry] = useState<null | {
    blob: Blob;
    visual: Record<string, number>;
    elapsed: number;
    title: string;
    mode: SessionMode;
  }>(null);

  const { stream, startRecording, pauseRecording, resumeRecording, stopRecording } = useRecorder({});
  const vision = useVisionTracker(videoRef, status === "recording" || status === "paused");
  const speech = useSpeechRecognition();

  // Bind the camera stream to the preview element.
  useEffect(() => {
    if (stream && videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch(() => {});
      setCamOn(true);
      setMicOn(true);
    }
    if (!stream) {
      setCamOn(false);
    }
  }, [stream]);

  // Timer
  useEffect(() => {
    if (status !== "recording") return;
    const id = window.setInterval(() => tick(), 1000);
    return () => window.clearInterval(id);
  }, [status, tick]);

  useEffect(() => {
    if (!stream) return;
    stream.getVideoTracks().forEach((t) => (t.enabled = camOn));
    stream.getAudioTracks().forEach((t) => (t.enabled = micOn));
  }, [camOn, micOn, stream]);

  useEffect(() => {
    return () => {
      speech.stop();
    };
  }, []);

  const activeQuestions = JOB_QUESTIONS[jobProfile] || JOB_QUESTIONS["General / Other"];

  const sessionTitle = useMemo(() => {
    if (mode === "interview") return `${jobProfile} Interview Practice`;
    if (mode === "technical") return "Technical Interview Practice";
    if (mode === "presentation") return "Presentation Practice";
    return "Elevator Pitch Practice";
  }, [mode, jobProfile]);

  const onStart = async () => {
    setError(null);
    setPipelineError(null);
    try {
      await startRecording();
      start();
      speech.start();
    } catch (err: any) {
      setError(
        err?.name === "NotAllowedError"
          ? "Camera and microphone permission was denied. Allow access in your browser settings to record."
          : err?.message || "Could not start camera and microphone.",
      );
    }
  };

  const handlePause = () => {
    pause();
    pauseRecording();
  };

  const handleResume = () => {
    resume();
    resumeRecording();
  };

  const updateStep = (id: string, stepStatus: PipelineStep["status"]) => {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, status: stepStatus } : s)));
  };

  const runPipeline = useCallback(
    async (payload: { blob: Blob; visual: Record<string, number>; elapsed: number; title: string; mode: SessionMode }) => {
      setProcessing(true);
      setPipelineError(null);
      setSteps(INITIAL_STEPS);

      const mark = (id: string, stepStatus: PipelineStep["status"]) => {
        setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, status: stepStatus } : s)));
      };

      try {
        mark("prepare", "active");
        let wavBlob: Blob;
        try {
          wavBlob = await blobToWav(payload.blob);
        } catch {
          wavBlob = new Blob([payload.blob], { type: payload.blob.type || "audio/webm" });
        }
        mark("prepare", "done");

        mark("create", "active");
        const created = await createSession(payload.title, payload.mode, payload.elapsed);
        const sessionId = created.id as string;
        mark("create", "done");

        mark("upload", "active");
        await uploadAudio(sessionId, wavBlob);
        mark("upload", "done");

        mark("transcribe", "active");
        await transcribeSession(sessionId);
        mark("transcribe", "done");

        mark("analyze", "active");
        await analyzeMetrics(sessionId, payload.visual);
        mark("analyze", "done");

        mark("feedback", "active");
        await generateFeedback(sessionId);
        mark("feedback", "done");

        mark("done", "active");
        try {
          const [freshSessions, analytics] = await Promise.all([getSessions(), getAnalytics()]);
          useSessionStore.setState({ sessions: freshSessions, analytics, error: null, initialized: true });
        } catch {
          await refresh();
        }
        mark("done", "done");
        setPendingRetry(null);
        reset();
        speech.stop();
        navigate({ to: "/sessions/$id", params: { id: sessionId } });
      } catch (err: any) {
        setSteps((prev) => prev.map((s) => (s.status === "active" ? { ...s, status: "error" } : s)));
        setPipelineError(err?.message || "The analysis pipeline could not complete.");
        setPendingRetry(payload);
      } finally {
        setProcessing(false);
      }
    },
    [navigate, refresh, reset, speech],
  );

  const onStop = async () => {
    if (processing) return;
    const liveSummary = vision.summaryRef.current;
    speech.stop();
    const rawBlob = await stopRecording();
    stop();
    const summary = vision.summaryRef.current ?? liveSummary;

    if (elapsed < 3 || rawBlob.size < 500) {
      setError("That recording was too short. Record at least 3 seconds so the signals can be measured.");
      reset();
      return;
    }

    const visual: Record<string, number> = {};
    if (summary) {
      visual.eyeContact = summary.eyeContact;
      visual.headStability = summary.headStability;
      if (summary.postureScore !== null) visual.postureScore = summary.postureScore;
      if (summary.fidgetScore !== null) visual.fidgetScore = summary.fidgetScore;
    }

    await runPipeline({
      blob: rawBlob,
      visual,
      elapsed: Math.max(elapsed, 1),
      title: sessionTitle,
      mode,
    });
  };

  const handleDiscard = async () => {
    if (processing) return;
    speech.stop();
    await stopRecording();
    reset();
    setError(null);
  };

  const closeProcessing = () => {
    if (processing) return;
    setSteps(INITIAL_STEPS);
    setPipelineError(null);
    setPendingRetry(null);
    reset();
  };

  const isBusy = processing;
  const isLive = status === "recording" || status === "paused";
  const pipelineFailed = !!pipelineError;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Recorder</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Practice session</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Presence signals are computed on-device with MediaPipe. Audio is sent only to your private account for transcription and gap analysis.
          </p>
        </div>
        <StatusPill status={processing ? "processing" : status} />
      </header>

      {error && (
        <div className="mt-4 flex items-start justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}</span>
          <button onClick={() => setError(null)} className="text-destructive/80 hover:text-destructive">Dismiss</button>
        </div>
      )}

      {/* Processing / pipeline state */}
      <AnimatePresence>
        {processing || pipelineError ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="mt-6 rounded-3xl border bg-card/70 p-6 shadow-elegant backdrop-blur"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">
                  {pipelineError ? "Analysis could not finish" : "Analysing your session"}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {pipelineError
                    ? pipelineError
                    : "Transcribing speech, extracting acoustic + speech signals, and building your private gap report."}
                </p>
              </div>
              {pipelineError && (
                <div className="flex gap-2">
                  {pendingRetry && (
                    <Button variant="hero" onClick={() => runPipeline(pendingRetry)}>
                      <RefreshCw className="h-4 w-4" /> Retry analysis
                    </Button>
                  )}
                  <Button variant="glass" onClick={closeProcessing}>Close</Button>
                </div>
              )}
            </div>

            <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
              {steps.map((step, i) => (
                <div
                  key={step.id}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border px-3.5 py-3",
                    step.status === "active" && "border-primary/40 bg-primary/5",
                    step.status === "done" && "border-[color:var(--success)]/25 bg-[color:var(--success)]/5",
                    step.status === "error" && "border-destructive/30 bg-destructive/5",
                    step.status === "pending" && "opacity-55",
                  )}
                >
                  <span className="mt-0.5 shrink-0">
                    {step.status === "done" ? (
                      <CheckCircle2 className="h-4 w-4 text-[color:var(--success)]" />
                    ) : step.status === "active" ? (
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    ) : step.status === "error" ? (
                      <AlertTriangle className="h-4 w-4 text-destructive" />
                    ) : (
                      <span className="grid h-4 w-4 place-items-center rounded-full border text-[9px] text-muted-foreground">{i + 1}</span>
                    )}
                  </span>
                  <div>
                    <p className="text-sm font-medium">{step.label}</p>
                    <p className="text-[11px] text-muted-foreground">{step.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {!processing && !pipelineError && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_330px]">
          <div className="space-y-4">
            {/* Prompter */}
            <AnimatePresence>
              {mode === "interview" && status === "idle" && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="glass-strong rounded-2xl border-primary/20 p-5 shadow-glow"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-primary">
                      <Briefcase className="h-5 w-5" />
                      <span className="text-sm font-semibold">{jobProfile} Profile</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        disabled={currentQuestionIdx === 0}
                        onClick={() => setCurrentQuestionIdx((p) => Math.max(0, p - 1))}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                      <span className="font-mono text-xs text-muted-foreground">
                        {currentQuestionIdx + 1} / {activeQuestions.length}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        disabled={currentQuestionIdx === activeQuestions.length - 1}
                        onClick={() => setCurrentQuestionIdx((p) => Math.min(activeQuestions.length - 1, p + 1))}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="mt-3 flex items-start gap-3">
                    <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <p className="text-base font-medium leading-relaxed">{activeQuestions[currentQuestionIdx]}</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Camera preview */}
            <div className="relative aspect-video overflow-hidden rounded-3xl border bg-black shadow-elegant">
              {stream ? (
                <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover" />
              ) : (
                <div className="grid h-full w-full place-items-center bg-gradient-to-br from-card to-secondary">
                  <div className="max-w-sm px-4 text-center">
                    <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl [background-image:var(--gradient-primary)] shadow-glow">
                      <Camera className="h-7 w-7 text-primary-foreground" />
                    </div>
                    <p className="mt-4 text-sm text-muted-foreground">
                      Frame yourself from the chest up and allow camera + microphone access. Visual signals stay on this
                      device; only derived scores are stored.
                    </p>
                    <Button variant="hero" size="sm" className="mt-4" onClick={onStart}>
                      Enable camera & mic
                    </Button>
                  </div>
                </div>
              )}

              {/* HUD */}
              <div className="pointer-events-none absolute inset-0 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="glass pointer-events-auto flex items-center gap-2 rounded-full px-3 py-1.5">
                    {(status === "recording" || status === "paused") && (
                      <motion.span
                        className={cn("h-2 w-2 rounded-full", status === "recording" ? "bg-destructive" : "bg-[color:var(--warning)]")}
                        animate={status === "recording" ? { opacity: [1, 0.3, 1] } : { opacity: 0.7 }}
                        transition={{ duration: 1.2, repeat: Infinity }}
                      />
                    )}
                    <span className="font-mono text-sm tabular-nums">{fmtDuration(elapsed)}</span>
                  </div>
                  <div className="glass pointer-events-auto flex items-center gap-3 rounded-full px-3 py-1.5 text-xs">
                    <span className="flex items-center gap-1.5">
                      {camOn ? <Camera className="h-3.5 w-3.5 text-[color:var(--success)]" /> : <CameraOff className="h-3.5 w-3.5 text-muted-foreground" />}
                      Camera
                    </span>
                    <span className="text-border">|</span>
                    <span className="flex items-center gap-1.5">
                      {micOn ? <Mic className="h-3.5 w-3.5 text-[color:var(--success)]" /> : <MicOff className="h-3.5 w-3.5 text-muted-foreground" />}
                      Mic
                    </span>
                  </div>
                </div>

                {isLive && vision.live.faceVisible && (
                  <div className="absolute left-1/2 top-4 -translate-x-1/2">
                    <span
                      className={cn(
                        "rounded-full px-3 py-1 text-[11px] font-medium backdrop-blur",
                        vision.live.gazeOnCamera
                          ? "border border-[color:var(--success)]/40 bg-[color:var(--success)]/15 text-[color:var(--success)]"
                          : "border border-[color:var(--warning)]/40 bg-[color:var(--warning)]/15 text-[color:var(--warning)]",
                      )}
                    >
                      {vision.live.gazeOnCamera ? "Looking at the camera" : vision.live.framing === "adjust" ? "Move closer to centre" : "Return to the lens"}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Controls */}
            <div className="glass-strong flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Toggle camera"
                  disabled={!stream}
                  onClick={() => setCamOn((v) => !v)}
                >
                  {camOn ? <Camera className="h-4 w-4" /> : <CameraOff className="h-4 w-4" />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Toggle mic"
                  disabled={!stream}
                  onClick={() => setMicOn((v) => !v)}
                >
                  {micOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                </Button>
                {stream && (
                  <span className="ml-1 text-xs text-muted-foreground">
                    {vision.status === "ready" ? "On-device tracking ready" : vision.status === "loading" ? "Loading tracker…" : vision.status === "unavailable" ? "Visual tracking unavailable" : ""}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {status === "idle" && (
                  <Button variant="hero" size="lg" onClick={onStart}>
                    <CircleDot className="h-4 w-4" /> Start recording
                  </Button>
                )}
                {status === "recording" && (
                  <>
                    <Button variant="glass" size="lg" onClick={handlePause}>
                      <Pause className="h-4 w-4" /> Pause
                    </Button>
                    <Button variant="danger" size="lg" onClick={onStop}>
                      <Square className="h-4 w-4" /> Stop & analyse
                    </Button>
                  </>
                )}
                {status === "paused" && (
                  <>
                    <Button variant="hero" size="lg" onClick={handleResume}>
                      <Play className="h-4 w-4" /> Resume
                    </Button>
                    <Button variant="danger" size="lg" onClick={onStop}>
                      <Square className="h-4 w-4" /> Stop & analyse
                    </Button>
                  </>
                )}
                {status === "stopped" && !processing && (
                  <span className="text-xs text-muted-foreground">Preparing analysis…</span>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Discard recording"
                  disabled={status === "idle" || processing}
                  onClick={handleDiscard}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Mode & profile selection */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="glass-strong rounded-2xl p-4">
                <p className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">Practice mode</p>
                <div className="grid grid-cols-2 gap-2">
                  {MODES.map((m) => (
                    <ModeButton
                      key={m.id}
                      m={m}
                      active={mode === m.id}
                      disabled={status !== "idle"}
                      onClick={() => setMode(m.id)}
                    />
                  ))}
                </div>
              </div>

              <div className="glass-strong rounded-2xl p-4">
                <p className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">Interview job profile</p>
                <div className="grid grid-cols-2 gap-2">
                  {Object.keys(JOB_QUESTIONS).map((job) => (
                    <button
                      key={job}
                      disabled={mode !== "interview" || status !== "idle"}
                      onClick={() => {
                        setJobProfile(job);
                        setCurrentQuestionIdx(0);
                      }}
                      className={cn(
                        "rounded-xl border bg-card/45 p-2.5 text-left text-xs font-semibold transition",
                        jobProfile === job && mode === "interview"
                          ? "border-primary/50 bg-primary/10 shadow-glow"
                          : "hover:bg-accent/40 disabled:opacity-50",
                      )}
                    >
                      {job}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Live signals */}
          <aside className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Live signals</p>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {vision.status === "ready" ? "On-device" : ""}
              </span>
            </div>

            <LiveMetric
              icon={Eye}
              label="Eye contact"
              value={vision.status === "ready" ? vision.live.eyeContact : null}
              suffix="%"
            />
            <LiveMetric
              icon={ShieldCheck}
              label="Posture"
              value={vision.status === "ready" ? vision.live.postureScore : null}
              suffix="pts"
            />
            <LiveMetric
              icon={Activity}
              label="Head stability"
              value={vision.status === "ready" ? vision.live.headStability : null}
              suffix="pts"
            />
            <LiveMetric
              icon={Music2}
              label="Restlessness"
              value={vision.status === "ready" ? vision.live.fidgetScore : null}
              suffix="pts"
              invert
            />
            <LiveMetric
              icon={Gauge}
              label="Pace (live transcript)"
              value={speech.live.supported ? speech.live.wpm : null}
              suffix=" WPM"
              max={200}
            />
            <LiveMetric
              icon={Volume2}
              label="Filler words (live)"
              value={speech.live.supported ? speech.live.fillerCount : null}
              suffix=""
              max={20}
              invert
            />

            <div className="rounded-2xl border bg-card/60 p-4 text-xs leading-relaxed text-muted-foreground shadow-card backdrop-blur">
              {vision.status === "unavailable" ? (
                <p className="text-[color:var(--warning)]">
                  On-device visual tracking could not load on this device. Audio and speech signals will still be analysed; presence metrics will be marked “not measured”.
                </p>
              ) : vision.status === "loading" ? (
                <p>Loading the on-device face + pose tracker…</p>
              ) : (
                <p>
                  Presence signals are measured locally from your camera. Nothing from your camera leaves the browser — only the derived scores are stored with your session.
                </p>
              )}
              {vision.error && <p className="mt-2 text-[10px] text-muted-foreground">{vision.error}</p>}
              {!speech.live.supported && (
                <p className="mt-2 text-[10px]">
                  Live transcription isn’t supported in this browser; your full speech analysis runs on the server after you stop.
                </p>
              )}
              {speech.live.error && <p className="mt-2 text-[10px] text-[color:var(--warning)]">{speech.live.error}</p>}
            </div>
          </aside>
        </div>
      )}

      {!processing && !pipelineError && status === "idle" && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-card/40 px-4 py-3 text-xs text-muted-foreground">
          <span>Tip: aim for 60–120 seconds so pace, fillers, pauses, and your presence signals all have enough data.</span>
          <Link to="/dashboard" className="inline-flex items-center gap-1 text-primary hover:underline">
            Back to dashboard <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const map: Record<string, string> = {
    idle: "bg-muted text-muted-foreground",
    recording: "bg-destructive/15 text-destructive",
    paused: "bg-[color:var(--warning)]/15 text-[color:var(--warning)]",
    stopped: "bg-[color:var(--success)]/15 text-[color:var(--success)]",
    processing: "bg-primary/15 text-primary",
  };
  return (
    <span className={cn("rounded-full px-3 py-1 text-xs font-medium capitalize", map[status] || map.idle)}>
      {status}
    </span>
  );
}

function ModeButton({
  m,
  active,
  disabled,
  onClick,
}: {
  m: { id: SessionMode; label: string; description: string };
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "group relative overflow-hidden rounded-xl border bg-card/40 p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60",
        active ? "border-primary/50 bg-primary/10 shadow-glow" : "hover:bg-accent/40",
      )}
    >
      <p className="text-sm font-semibold">{m.label}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{m.description}</p>
    </button>
  );
}

function LiveMetric({
  icon: Icon,
  label,
  value,
  suffix,
  max = 100,
  invert = false,
}: {
  icon: any;
  label: string;
  value: number | null;
  suffix: string;
  max?: number;
  invert?: boolean;
}) {
  const hasValue = value !== null && value !== undefined && !Number.isNaN(value);
  const pct = hasValue ? Math.min(100, Math.max(0, ((value as number) / max) * 100)) : 0;
  const ringValue = invert ? 100 - pct : pct;
  return (
    <motion.div
      layout
      className="flex items-center gap-4 rounded-2xl border bg-card/60 p-4 shadow-card backdrop-blur"
    >
      <CircularProgress value={ringValue} size={64} stroke={6} sublabel="" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className="mt-1 flex items-baseline gap-1 text-xl font-semibold tabular-nums">
          {hasValue ? Math.round(value as number) : "—"}
          <span className="text-xs text-muted-foreground">{suffix}</span>
        </p>
      </div>
      <Icon className="h-4 w-4 shrink-0 text-primary" />
    </motion.div>
  );
}
