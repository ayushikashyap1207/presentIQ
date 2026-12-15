import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

export function TrendPill({
  direction,
  text,
  className,
  neutralLabel = "No change",
}: {
  direction: "improved" | "declined" | "stable" | "improving" | "declining";
  text?: string;
  className?: string;
  neutralLabel?: string;
}) {
  const isUp = direction === "improved" || direction === "improving";
  const isDown = direction === "declined" || direction === "declining";
  const Icon = isUp ? ArrowUpRight : isDown ? ArrowDownRight : Minus;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
        isUp && "border-[color:var(--success)]/30 bg-[color:var(--success)]/10 text-[color:var(--success)]",
        isDown && "border-destructive/30 bg-destructive/10 text-destructive",
        !isUp && !isDown && "border-border bg-muted/50 text-muted-foreground",
        className,
      )}
    >
      <Icon className="h-3 w-3" />
      {text ?? (isUp ? "Improved" : isDown ? "Declined" : neutralLabel)}
    </span>
  );
}
