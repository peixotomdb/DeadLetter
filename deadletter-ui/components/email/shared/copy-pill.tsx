"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"

type CopyPillProps = {
  value?: string
  fallback?: string
  mono?: boolean
}

export function CopyPill({ value, fallback = "unknown", mono }: CopyPillProps) {
  const [copied, setCopied] = useState(false)
  const hasValue = Boolean(value && value.trim())
  const display = hasValue ? value ?? "" : fallback

  const handleCopy = async () => {
    if (!hasValue || !value) {
      return
    }
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    } catch {
      setCopied(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn(
        "flex w-full items-center justify-between rounded-md border border-border/60 bg-background/80 px-2 py-1 text-left text-sm",
        mono && "font-mono",
      )}
    >
      <span className="truncate">{display}</span>
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{copied ? "copied" : "copy"}</span>
    </button>
  )
}
