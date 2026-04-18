import type React from "react"
import { cn } from "@/lib/utils"

/**
 * Unified page primitives for deadLetter tool screens.
 * Keeps every page visually identical in rhythm, spacing, and typography.
 */

export function ToolBanner({
  icon,
  title,
  status,
  statusLabel,
  meta,
  right,
  children,
}: {
  icon: React.ReactNode
  title: string
  status?: "ok" | "warn" | "err" | "idle"
  statusLabel?: string
  meta?: string
  right?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <div className="hairline rounded-[var(--radius)] bg-card p-4">
      <div className="mb-3 flex items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--elev-2)] text-foreground/80">
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="text-[13px] font-semibold tracking-tight">{title}</h2>
            {status && <StatusPill status={status}>{statusLabel ?? status}</StatusPill>}
          </div>
          {meta && (
            <p className="mono mt-0.5 truncate text-[11px] text-muted-foreground">{meta}</p>
          )}
        </div>
        {right && <div className="flex shrink-0 items-center gap-1.5">{right}</div>}
      </div>
      {children}
    </div>
  )
}

export function StatGrid({
  cols = 4,
  items,
}: {
  cols?: 2 | 3 | 4
  items: Array<{ label: string; value: string; sub?: string; tone?: "default" | "ok" | "warn" | "err" }>
}) {
  const gridClass = cols === 4 ? "grid-cols-4" : cols === 3 ? "grid-cols-3" : "grid-cols-2"
  return (
    <div className={cn("grid gap-4", gridClass)}>
      {items.map((s) => (
        <StatTile key={s.label} {...s} />
      ))}
    </div>
  )
}

export function StatTile({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string
  value: string
  sub?: string
  tone?: "default" | "ok" | "warn" | "err"
}) {
  const toneClass =
    tone === "ok"
      ? "text-[var(--status-ok)]"
      : tone === "warn"
        ? "text-[var(--status-warn)]"
        : tone === "err"
          ? "text-[var(--status-err)]"
          : "text-muted-foreground"
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mono mt-1 truncate text-[18px] font-semibold leading-none">{value}</p>
      {sub && <p className={cn("mono mt-1 truncate text-[10px]", toneClass)}>{sub}</p>}
    </div>
  )
}

export function StatusPill({
  status,
  children,
}: {
  status: "ok" | "warn" | "err" | "idle"
  children: React.ReactNode
}) {
  const cls =
    status === "ok"
      ? "pill-ok"
      : status === "warn"
        ? "pill-warn"
        : status === "err"
          ? "pill-err"
          : ""
  const dotCls =
    status === "ok"
      ? "bg-[var(--status-ok)]"
      : status === "warn"
        ? "bg-[var(--status-warn)]"
        : status === "err"
          ? "bg-[var(--status-err)]"
          : "bg-muted-foreground/50"
  return (
    <span className={cn("pill !text-[10px]", cls)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", dotCls)} />
      {children}
    </span>
  )
}

export function SectionHead({
  title,
  right,
}: {
  title: string
  right?: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
      </h3>
      {right}
    </div>
  )
}

export function PageToolbar({
  title,
  subtitle,
  right,
}: {
  title: string
  subtitle?: string
  right?: React.ReactNode
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
        {subtitle && <p className="mt-0.5 text-[11px] text-muted-foreground">{subtitle}</p>}
      </div>
      {right && <div className="flex shrink-0 items-center gap-1.5">{right}</div>}
    </div>
  )
}

export function PageContainer({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("min-h-0 flex-1 overflow-y-auto", className)}>
      <div className="mx-auto max-w-[1400px] px-6 py-5 space-y-5">{children}</div>
    </div>
  )
}
