"use client"

import { useState } from "react"
import { Copy } from "lucide-react"
import { cn } from "@/lib/utils"

type CopyIconButtonProps = {
  value?: string
  label: string
}

export function CopyIconButton({ value, label }: CopyIconButtonProps) {
  const [copied, setCopied] = useState(false)
  const hasValue = Boolean(value && value.trim())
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
      disabled={!hasValue}
      className="group relative inline-flex h-7 w-7 items-center justify-center rounded-full border border-border/70 text-muted-foreground transition-colors hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <Copy className="h-3.5 w-3.5" />
      <span className="sr-only">{label}</span>
      <span
        className={cn(
          "pointer-events-none absolute -bottom-4 text-[10px] text-muted-foreground transition-opacity",
          copied ? "opacity-100 text-emerald-500" : "opacity-0 group-hover:opacity-100",
        )}
      >
        {copied ? "copied" : "copy"}
      </span>
    </button>
  )
}
