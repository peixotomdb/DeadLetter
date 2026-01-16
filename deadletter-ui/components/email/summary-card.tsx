"use client"

import type { ComponentType, CSSProperties, ReactNode } from "react"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"

type Variant = "default" | "accent" | "warn" | "minimal"

type SummaryCardProps = {
  icon: ComponentType<{ className?: string }>
  title: string
  children: ReactNode
  variant?: Variant
  className?: string
  indicator?: ReactNode
  pulse?: boolean
}

const palettes: Record<Variant, { wrapper: string; iconRing: string; icon: string; tone: string }> = {
  default: {
    wrapper: "border-border/60 bg-background/80",
    iconRing: "border-border/50 bg-background text-muted-foreground",
    icon: "text-foreground/80",
    tone: "oklch(0.7 0.05 250)",
  },
  accent: {
    wrapper: "border-emerald-300/70 bg-emerald-500/5",
    iconRing: "border-emerald-300/60 bg-emerald-500/10",
    icon: "text-emerald-500",
    tone: "oklch(0.75 0.2 150)",
  },
  warn: {
    wrapper: "border-amber-300/70 bg-amber-400/5",
    iconRing: "border-amber-300/50 bg-amber-400/10",
    icon: "text-amber-500",
    tone: "oklch(0.78 0.16 80)",
  },
  minimal: {
    wrapper: "border-border/40 bg-transparent shadow-none",
    iconRing: "border-border/40 bg-muted/50",
    icon: "text-foreground/80",
    tone: "oklch(0.7 0.05 250)",
  },
}

export function SummaryCard({
  icon: Icon,
  title,
  children,
  variant = "default",
  className,
  indicator,
  pulse,
}: SummaryCardProps) {
  const palette = palettes[variant] ?? palettes.default

  return (
    <Card
      data-variant={variant}
      className={cn(
        "group relative isolate flex h-full flex-col justify-between overflow-hidden rounded-2xl border px-4 py-3 transition-[border,box-shadow,background]",
        palette.wrapper,
        pulse && "summary-pulse",
        className,
      )}
      style={{ "--summary-card-tone": palette.tone } as CSSProperties}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={cn(
              "flex h-9 w-9 items-center justify-center rounded-full border text-sm transition-colors",
              palette.iconRing,
            )}
          >
            <Icon className={cn("h-4 w-4", palette.icon)} />
          </div>
          <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{title}</span>
        </div>
        {indicator}
      </div>
      <div className="mt-3 space-y-1 text-xs leading-relaxed text-muted-foreground">{children}</div>
    </Card>
  )
}
