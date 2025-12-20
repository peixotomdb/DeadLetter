"use client"

import type { ComponentType, ReactNode } from "react"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"

type SummaryCardProps = {
  icon: ComponentType<{ className?: string }>
  title: string
  children: ReactNode
  variant?: "default" | "accent" | "warn"
  className?: string
}

const palettes: Record<NonNullable<SummaryCardProps["variant"]>, { wrapper: string; icon: string }> = {
  default: { wrapper: "border-accent bg-foreground/2", icon: "text-foreground" },
  accent: { wrapper: "border-accent bg-foreground/2 ", icon: "text-foreground" },
  warn: { wrapper: "border-amber-500/30 bg-amber-500/10", icon: "text-amber-500" },
}

export function SummaryCard({ icon: Icon, title, children, variant = "default", className }: SummaryCardProps) {
  const palette = palettes[variant]
  return (
    <Card className={cn("h-full rounded-xl border px-3 py-2", palette.wrapper, className)}>
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">
        <Icon className={cn("h-4 w-4", palette.icon)} />
        <span>{title}</span>
      </div>
      <div className="space-y-1 text-xs leading-relaxed text-foreground">{children}</div>
    </Card>
  )
}
