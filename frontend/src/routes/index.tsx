import { createFileRoute, Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import {
  Sparkles, Eye, Mic, Gauge, ShieldCheck, BarChart3, ArrowRight,
  Play, Activity, Target, TrendingUp, Lock, Download, Dumbbell, ChevronDown, CheckCircle2,
  Users, MessageSquare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMemo, useState } from "react";
import { useAuthStore } from "@/store";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "PresentIQ — Find the gaps in your presentations and track improvement" },
      { name: "description", content: "PresentIQ records your practice talk, measures real presence and speech signals, ranks what to fix, and tracks how much you improve from your past sessions." },
      { property: "og:title", content: "PresentIQ — AI Presentation Gap Coach" },
      { property: "og:description", content: "Gap analysis, targeted drills, and proven progress — private to your account." },
    ],
  }),
  component: Landing,
});

const FEATURES = [
  {
    icon: Users,
    title: "AI persona roleplay",
    desc: "Hold a 4-turn conversation with a tough interviewer, skeptical client or teammate. The persona reacts to what you actually said, not a fixed question list.",
  },
  {
    icon: Eye,
    title: "Real on-device presence tracking",
    desc: "MediaPipe face + pose landmarks estimate eye contact, posture, head stability, and restlessness right in your browser — raw camera frames never leave your device.",
  },
  {
    icon: MessageSquare,
    title: "Rubric-based content scores",
    desc: "An LLM judge scores structure, specificity, evidence, persuasion or empathy — with transcript quotes as evidence and a deterministic fallback.",
  },
  {
    icon: Mic,
    title: "Measured speech analytics",
    desc: "faster-whisper and librosa extract pace (WPM), filler words, long pauses, pitch variety, and volume consistency from your recording.",
  },
  {
    icon: Target,
    title: "Ranked gap analysis",
    desc: "Every signal is scored against its ideal target and ranked by impact, so you know exactly which adjustment to make first — and which drill to practise.",
  },
  {
    icon: TrendingUp,
    title: "Progress against your past",
    desc: "Baseline vs latest, session-over-session deltas, per-metric trend lines, and recurring gaps that keep resurfacing across sessions.",
  },
  {
    icon: Dumbbell,
    title: "Specific fixes and drills",
    desc: "“Be more confident” is not a metric. You get concrete adjustments like returning your gaze to the lens at each new sentence, plus a drill for it.",
  },
  {
    icon: Lock,
    title: "Private, account-isolated data",
    desc: "JWT-protected accounts, bcrypt-hashed passwords, per-user recordings and reports, one-click data export, and permanent account deletion.",
  },
];

const STEPS = [
  { n: "01", t: "Record a practice session", d: "Pick a mode and question, then speak for 60–120 seconds. Presence signals are tracked on-device." },
  { n: "02", t: "Read your gap report", d: "See an overall score, category scores, each metric vs. its target, a ranked adjustment plan, and targeted drills." },
  { n: "03", t: "Watch your gaps close", d: "Record again. PresentIQ compares every signal with your previous session and shows whether you are improving." },
];

const SIGNAL_GROUPS = [
  {
    title: "Presence",
    items: ["Eye contact %", "Posture score", "Head stability", "Restlessness"],
    note: "Tracked on-device from face and pose landmarks.",
  },
  {
    title: "Voice",
    items: ["Vocal variety (pitch)", "Volume consistency"],
    note: "Extracted from your audio with librosa.",
  },
  {
    title: "Fluency",
    items: ["Words per minute", "Filler words / min", "Long pauses"],
    note: "Derived from word-level transcript timestamps.",
  },
];

const FAQ = [
  {
    q: "Is my video uploaded anywhere?",
    a: "No. Camera frames are analysed on-device with MediaPipe to produce derived scores like eye contact %, posture score and head stability. Raw video never leaves your browser. The audio recording is uploaded to your private account on the PresentIQ server for transcription and speech analysis, and is removed when you delete the session or account.",
  },
  {
    q: "How is the score calculated?",
    a: "Each measurable signal is normalised to a 0–100 score relative to its ideal target band (for example 120–160 WPM, ≥70% eye contact, ≤2 fillers per minute). Signals are combined with fixed weights into Presence, Voice and Fluency categories and an overall score. Signals that could not be measured are marked “not measured” and excluded — no random or invented values.",
  },
  {
    q: "How does it show what I need to fix?",
    a: "Every session produces a ranked action plan. Each gap shows your current value, the ideal target, a 0–100 score, a one-line diagnosis, the concrete adjustment to make, and a practice drill. Across multiple sessions, recurring gaps are highlighted so you know what still needs work.",
  },
  {
    q: "Is my data safe from other users?",
    a: "Every API request is authenticated with a JWT and scoped to your user ID. Other accounts cannot list, open, analyse, export, or delete your sessions — the API returns 404 even if they know a session ID. Passwords are stored as bcrypt hashes, and you can export or permanently delete your data from Settings.",
  },
];

function Landing() {
  const status = useAuthStore((s) => s.status);
  const authenticated = status === "authenticated";
  return (
    <div>
      <Hero authenticated={authenticated} />
      <TrustStrip />
      <Features />
      <Signals />
      <HowItWorks />
      <PrivacyBand />
      <Faq />
      <CtaBand authenticated={authenticated} />
    </div>
  );
}

function Hero({ authenticated }: { authenticated: boolean }) {
  return (
    <section className="relative isolate overflow-hidden">
      <div className="absolute inset-0 -z-10 grid-bg" />
      <div className="mx-auto max-w-7xl px-4 pb-20 pt-20 sm:px-6 lg:px-8 lg:pt-28">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mx-auto max-w-3xl text-center"
        >
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            <Sparkles className="h-3 w-3" /> Honest, measurable presentation coaching
          </span>
          <h1 className="mt-6 text-balance text-4xl font-bold tracking-tight sm:text-6xl lg:text-7xl">
            Practise the <span className="gradient-text">conversation</span> before it matters.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-balance text-base text-muted-foreground sm:text-lg">
            Hold a realistic roleplay with an AI persona that reacts to what you say. Get rubric-based content scores,
            delivery signals, and a grounded coach — then track how your gaps close over time.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            {authenticated ? (
              <>
                <Button asChild variant="hero" size="xl">
                  <Link to="/roleplay"><Play className="h-4 w-4" /> Start a roleplay</Link>
                </Button>
                <Button asChild variant="glass" size="xl">
                  <Link to="/dashboard">Open dashboard <ArrowRight className="h-4 w-4" /></Link>
                </Button>
              </>
            ) : (
              <>
                <Button asChild variant="hero" size="xl">
                  <Link to="/register"><Play className="h-4 w-4" /> Create free account</Link>
                </Button>
                <Button asChild variant="glass" size="xl">
                  <Link to="/login">Sign in <ArrowRight className="h-4 w-4" /></Link>
                </Button>
              </>
            )}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            No credit card. Your recordings and reports are private to your account.
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="relative mx-auto mt-16 max-w-5xl"
        >
          <div className="glass-strong rounded-3xl p-3 shadow-elegant">
            <div className="relative aspect-[16/9] overflow-hidden rounded-2xl border bg-gradient-to-br from-card to-secondary">
              <div className="absolute inset-0 grid grid-cols-3">
                <div className="col-span-2 p-6">
                  <div className="flex h-full flex-col justify-between rounded-2xl border border-dashed border-border/60 bg-background/40 p-5">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-destructive" /> Practice session · 01:12</span>
                      <span>On-device presence tracking</span>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      {[
                        { label: "Eye contact", value: "82%", target: "≥ 70%", status: "Strength" },
                        { label: "Speaking pace", value: "138 WPM", target: "120–160", status: "Strength" },
                        { label: "Filler words", value: "4", target: "≤ 2/min", status: "Needs work" },
                      ].map((s) => (
                        <div key={s.label} className="rounded-xl border bg-card/60 p-3">
                          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{s.label}</p>
                          <p className="mt-1 text-xl font-semibold tabular-nums">{s.value}</p>
                          <p className="mt-0.5 text-[10px] text-muted-foreground">Target {s.target}</p>
                        </div>
                      ))}
                    </div>
                    <div className="rounded-xl border border-[color:var(--warning)]/30 bg-[color:var(--warning)]/10 p-3 text-xs">
                      <span className="font-semibold text-[color:var(--warning)]">Priority fix:</span> replace “um” and “like” with a one-second silent pause. Drill: Silent Swap.
                    </div>
                  </div>
                </div>
                <div className="space-y-3 border-l border-border/50 p-4">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Gap report preview</p>
                  {[
                    { l: "Overall score", v: "76", i: Sparkles },
                    { l: "Presence", v: "84", i: Eye },
                    { l: "Voice", v: "79", i: Activity },
                    { l: "Fluency", v: "66", i: Gauge },
                    { l: "Progress vs baseline", v: "+12 pts", i: TrendingUp },
                  ].map((m) => (
                    <motion.div
                      key={m.l}
                      initial={{ opacity: 0, x: 10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.3 }}
                      className="glass rounded-xl p-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{m.l}</span>
                        <m.i className="h-3.5 w-3.5 text-primary" />
                      </div>
                      <p className="mt-1 text-xl font-semibold tabular-nums">{m.v}</p>
                    </motion.div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

function TrustStrip() {
  return (
    <section className="border-y bg-card/30 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-8 gap-y-3 px-4 py-5 text-xs text-muted-foreground sm:px-6 lg:px-8">
        {[
          "9 measurable signals scored against ideal targets",
          "On-device camera tracking — raw video never uploaded",
          "Ranked adjustment plan + practice drills",
          "Per-user encrypted-token accounts & data export",
        ].map((item) => (
          <span key={item} className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-[color:var(--success)]" /> {item}
          </span>
        ))}
      </div>
    </section>
  );
}

function Features() {
  return (
    <section className="mx-auto max-w-7xl px-4 py-24 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-2xl text-center">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Built to show exactly what to adjust</h2>
        <p className="mt-3 text-muted-foreground">
          Not a vanity score. Every screen points to the gap, the fix, and the proof of progress.
        </p>
      </div>
      <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f, i) => (
          <motion.div
            key={f.title}
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: i * 0.05 }}
            className="rounded-2xl border bg-card/60 p-6 shadow-card backdrop-blur"
          >
            <div className="grid h-10 w-10 place-items-center rounded-xl [background-image:var(--gradient-primary)] text-primary-foreground shadow-glow">
              <f.icon className="h-5 w-5" />
            </div>
            <h3 className="mt-4 text-sm font-semibold">{f.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.desc}</p>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

function Signals() {
  return (
    <section className="border-y bg-card/25 backdrop-blur">
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <BarChart3 className="mx-auto h-6 w-6 text-primary" />
          <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Nine signals. Three clear categories.</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Each metric is compared against an evidence-informed ideal band and converted into a 0–100 score.
          </p>
        </div>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {SIGNAL_GROUPS.map((group) => (
            <div key={group.title} className="rounded-2xl border bg-card/60 p-5 shadow-card">
              <h3 className="text-sm font-semibold">{group.title}</h3>
              <ul className="mt-3 space-y-2 text-sm">
                {group.items.map((item) => (
                  <li key={item} className="flex items-center gap-2 text-muted-foreground">
                    <span className="h-1.5 w-1.5 rounded-full bg-primary" /> {item}
                  </li>
                ))}
              </ul>
              <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">{group.note}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section className="mx-auto max-w-7xl px-4 py-24 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-2xl text-center">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">From recording to action plan in one flow</h2>
      </div>
      <div className="mt-12 grid gap-4 md:grid-cols-3">
        {STEPS.map((s, i) => (
          <motion.div
            key={s.n}
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: i * 0.08 }}
            className="rounded-2xl border bg-card/60 p-6 shadow-card backdrop-blur"
          >
            <span className="font-mono text-xs text-primary">{s.n}</span>
            <h3 className="mt-2 text-lg font-semibold tracking-tight">{s.t}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.d}</p>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

function PrivacyBand() {
  return (
    <section className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-8">
      <div className="grid gap-4 rounded-3xl border bg-card/50 p-6 backdrop-blur md:grid-cols-3 md:p-8">
        <div>
          <div className="grid h-10 w-10 place-items-center rounded-xl [background-image:var(--gradient-success)] text-primary-foreground">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-lg font-semibold tracking-tight">Every account is isolated</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Sessions, metrics, transcripts, and feedback are tied to your user ID. The API requires a valid JWT on every data route and returns 404 for another user’s session IDs.
          </p>
        </div>
        <div>
          <div className="grid h-10 w-10 place-items-center rounded-xl [background-image:var(--gradient-cyan)] text-primary-foreground">
            <Lock className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-lg font-semibold tracking-tight">Camera stays on-device</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Presence signals are computed from MediaPipe landmarks in your browser. Only derived numeric scores are attached to your session — raw video is never uploaded.
          </p>
        </div>
        <div>
          <div className="grid h-10 w-10 place-items-center rounded-xl [background-image:var(--gradient-primary)] text-primary-foreground">
            <Download className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-lg font-semibold tracking-tight">Export or delete anytime</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Download a full JSON export of your data from Settings, or permanently delete your account, recordings, and reports with password confirmation.
          </p>
        </div>
      </div>
    </section>
  );
}

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  const items = useMemo(() => FAQ, []);
  return (
    <section className="mx-auto max-w-3xl px-4 py-20 sm:px-6 lg:px-8">
      <h2 className="text-center text-3xl font-semibold tracking-tight sm:text-4xl">Frequently asked</h2>
      <div className="mt-10 space-y-3">
        {items.map((f, i) => {
          const isOpen = open === i;
          return (
            <div key={f.q} className="overflow-hidden rounded-xl border bg-card/60 backdrop-blur">
              <button
                onClick={() => setOpen(isOpen ? null : i)}
                className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
              >
                <span className="text-sm font-medium">{f.q}</span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? "rotate-180" : ""}`} />
              </button>
              <motion.div
                initial={false}
                animate={{ height: isOpen ? "auto" : 0, opacity: isOpen ? 1 : 0 }}
                className="overflow-hidden px-5 text-sm text-muted-foreground"
              >
                <p className="pb-4 leading-relaxed">{f.a}</p>
              </motion.div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function CtaBand({ authenticated }: { authenticated: boolean }) {
  return (
    <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
      <div className="relative overflow-hidden rounded-3xl border p-10 text-center shadow-elegant [background-image:var(--gradient-indigo)]">
        <div className="absolute inset-0 grid-bg opacity-30" />
        <div className="relative">
          <h3 className="text-2xl font-semibold text-primary-foreground sm:text-3xl">
            Your next tough conversation deserves a rehearsal.
          </h3>
          <p className="mt-2 text-sm text-primary-foreground/80">
            Pick a persona, hold a four-turn roleplay, and get content + delivery scores in one report.
          </p>
          <div className="mt-6 flex justify-center">
            <Button asChild variant="glass" size="lg">
              <Link to={authenticated ? "/roleplay" : "/register"}>
                {authenticated ? "Start a roleplay" : "Create your account"} <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
