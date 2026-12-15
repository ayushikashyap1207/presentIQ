import { cn } from "@/lib/utils";
import type { MetricStatus } from "@/types";

const STYLES: Record<MetricStatus, string> = {
  strong: "bg-[color:var(--success)]/15 text-[color:var(--success)] border-[color:var(--success)]/30",
  on_track: "bg-[color:var(--cyan)]/15 text-[color:var(--cyan)] border-[color:var(--cyan)]/30",
  needs_work: "bg-[color:var(--warning)]/15 text-[color:var(--warning)] border-[color:var(--warning)]/30",
  critical: "bg-destructive/15 text-destructive border-destructive/30",
  not_measured: "bg-muted/60 text-muted-foreground border-border",
};

const DEFAULT_LABEL: Record<MetricStatus, string> = {
  strong: "Strength",
  on_track: "On track",
  needs_work: "Needs work",
  critical: "Priority fix",
  not_measured: "Not measured",
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: MetricStatus;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
        STYLES[status] || STYLES.not_measured,
        className,
      )}
    >
      {label || DEFAULT_LABEL[status] || status}
    </span>
  );
}
