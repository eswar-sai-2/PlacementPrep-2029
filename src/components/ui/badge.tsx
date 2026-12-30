import React from "react";
import { cn } from "@/lib/utils/cn";

type BadgeVariant =
  | "default"
  | "teal"
  | "amber"
  | "rose"
  | "sky"
  | "violet"
  | "emerald";

const variantStyles: Record<BadgeVariant, string> = {
  default: "bg-[#142944] text-slate-300 border-[#29466b]",
  teal: "bg-teal-500/15 text-teal-300 border-teal-500/30",
  amber: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  rose: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  sky: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  violet: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  emerald: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export function Badge({
  className,
  variant = "default",
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap",
        variantStyles[variant],
        className
      )}
      {...props}
    />
  );
}
