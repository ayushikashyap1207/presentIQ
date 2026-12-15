import { motion } from "framer-motion";
import { AlertTriangle, Dumbbell, Lightbulb, Target } from "lucide-react";
import type { GapItem } from "@/types";
import { StatusBadge } from "./status-badge";
import { cn } from "@/lib/utils";
import { CATEGORY_LABEL } from "@/constants";

function barColor(status: GapItem["status"]) {
  if (status === "strong") return "bg-[color:var(--success)]";
  if (status === "on_track") return "bg-[color:var(--cyan)]";
  if (status === "needs_work") return "bg-[color:var(--warning)]";
  if (status === "critical") return "bg-destructive";
  return "bg-muted";
}

export function GapScoreBar({ gap }: { gap: GapItem }) {
  const score = gap.score ?? 0;
  return (
    <div className="relative h-2 w-full overflow-hidden rounded-full bg-muted/70">
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${Math.max(2, score)}%` }}
        transition={{ duration: 0.6, ease: "easeOut" }}
        className={cn("h-full rounded-full", barColor(gap.status))}
      />
      <div className="absolute left-[70%] top-0 h-full w-px bg-foreground/25" title="On-track threshold (70)" />
    </div>
  );
}

export function GapCard({
  gap,
  rank,
  compact = false,
  delay = 0,
}: {
  gap: GapItem;
  rank?: number;
  compact?: boolean;
  delay?: number;
}) {
  const measured = gap.status !== "not_measured" && gap.score !== null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      className={cn(
        "rounded-2xl border bg-card/60 p-4 shadow-card backdrop-blur",
        gap.severity === "high" && "border-destructive/30",
        gap.severity === "medium" && "border-[color:var(--warning)]/25",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          {typeof rank === "number" && (
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg [background-image:var(--gradient-primary)] text-xs font-semibold text-primary-foreground">
              {rank}
            </span>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold">{gap.label}</p>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {CATEGORY_LABEL[gap.category] || gap.category}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Current: <span className="font-medium text-foreground">{gap.current_display}</span>
              {" · "}Target: <span className="font-medium text-foreground">{gap.target}</span>
            </p>
          </div>
        </div>
        <div className="text-right">
          <StatusBadge status={gap.status} label={gap.status_label} />
          {measured && (
            <p className="mt-1 text-xs text-muted-foreground">
              {(gap.score ?? 0).toFixed(0)}/100
            </p>
          )}
        </div>
      </div>

      {measured && (
        <div className="mt-3">
          <GapScoreBar gap={gap} />
          <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
            <span>Needs work</span>
            <span>On track</span>
            <span>Strength</span>
          </div>
        </div>
      )}

      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{gap.insight}</p>

      {!compact && (gap.fix || gap.drill) && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {gap.fix && (
            <div className="rounded-xl border border-border/60 bg-background/40 p-3">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
                {gap.status === "strong" ? <Lightbulb className="h-3.5 w-3.5" /> : <Target className="h-3.5 w-3.5" />}
                {gap.status === "strong" ? "Keep doing" : "Adjustment"}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed">{gap.fix}</p>
            </div>
          )}
          {gap.drill && (
            <div className="rounded-xl border border-border/60 bg-background/40 p-3">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--violet)]">
                <Dumbbell className="h-3.5 w-3.5" /> Practice drill
              </p>
              <p className="mt-1.5 text-xs leading-relaxed">{gap.drill}</p>
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}

export function PriorityCallout({ gap }: { gap: GapItem }) {
  return (
    <div className="rounded-2xl border border-[color:var(--warning)]/30 bg-[color:var(--warning)]/5 p-4">
      <div className="flex items-start gap-3">
        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[color:var(--warning)]/20 text-[color:var(--warning)]">
          <AlertTriangle className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">{gap.label}</p>
            <StatusBadge status={gap.status} label={gap.status_label} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{gap.insight}</p>
          {gap.fix && <p className="mt-2 text-xs"><span className="font-semibold">Fix:</span> {gap.fix}</p>}
          {gap.drill && <p className="mt-1 text-xs text-muted-foreground"><span className="font-semibold text-foreground">Drill:</span> {gap.drill}</p>}
        </div>
      </div>
    </div>
  );
}
