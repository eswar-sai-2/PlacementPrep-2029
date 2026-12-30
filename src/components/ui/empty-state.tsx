import React from "react";
import { cn } from "@/lib/utils/cn";

export interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-[#29466b] bg-[#0b1829]/70 px-6 py-10 text-center",
        className
      )}
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[#1c324f] bg-[#0f2036] text-teal-400">
        {icon}
      </div>
      <h4 className="text-sm font-semibold text-slate-100">{title}</h4>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#8ba2be]">
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
