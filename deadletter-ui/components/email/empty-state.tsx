"use client"

import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

type EmptyStateProps = {
  title: string
  subtitle: string
  icon?: ReactNode
  compact?: boolean
}

export function EmptyState({ title, subtitle, icon, compact }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "text-muted-foreground flex flex-col items-center text-center",
        compact ? "py-6 px-3 gap-1" : "flex-1 justify-center gap-2 px-6",
      )}
    >
      {icon}
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground max-w-xs">{subtitle}</p>
    </div>
  )
}
