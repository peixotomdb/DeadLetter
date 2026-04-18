"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Sparkles, Send, Receipt, KeyRound, Bell, Hash, FileText, Loader2 } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { sendTestEmail } from "@/lib/api/client"
import { cn } from "@/lib/utils"

type Template = {
  id: string
  title: string
  sender: string
  subject: string
  tone: "brand" | "ops" | "security" | "billing" | "plain" | "auth"
  icon: React.ReactNode
  blurb: string
}

const TEMPLATES: Template[] = [
  {
    id: "welcome",
    title: "Welcome",
    sender: "Acme",
    subject: "Welcome aboard",
    tone: "brand",
    icon: <Send className="h-4 w-4" />,
    blurb: "Onboarding HTML with CTA button.",
  },
  {
    id: "receipt",
    title: "Receipt",
    sender: "billing@acme.test",
    subject: "Order #A-1042 · $28.00",
    tone: "billing",
    icon: <Receipt className="h-4 w-4" />,
    blurb: "Itemised receipt table, transactional layout.",
  },
  {
    id: "reset",
    title: "Password reset",
    sender: "security@acme.test",
    subject: "Reset your password",
    tone: "security",
    icon: <KeyRound className="h-4 w-4" />,
    blurb: "Reset link · 15-minute expiry copy.",
  },
  {
    id: "otp",
    title: "OTP code",
    sender: "auth@acme.test",
    subject: "Your code: 738214",
    tone: "auth",
    icon: <Hash className="h-4 w-4" />,
    blurb: "Centered 6-digit verification code.",
  },
  {
    id: "alert",
    title: "Ops alert",
    sender: "alerts@ops.test",
    subject: "[FIRING] api-gateway p99 > 500ms",
    tone: "ops",
    icon: <Bell className="h-4 w-4" />,
    blurb: "Dark monospace alert body, red rail.",
  },
  {
    id: "plain",
    title: "Plain text",
    sender: "bot@deadletter.local",
    subject: "Plain text ping",
    tone: "plain",
    icon: <FileText className="h-4 w-4" />,
    blurb: "No HTML — just vibes.",
  },
]

const TONE_CLASS: Record<Template["tone"], string> = {
  brand: "text-[var(--accent-red)] border-[var(--accent-red-border)] bg-[var(--accent-red-bg)]",
  ops: "text-[var(--status-warn)] border-[color-mix(in_oklab,var(--status-warn)_35%,transparent)] bg-[color-mix(in_oklab,var(--status-warn)_10%,transparent)]",
  security: "text-[var(--status-err)] border-[color-mix(in_oklab,var(--status-err)_35%,transparent)] bg-[color-mix(in_oklab,var(--status-err)_10%,transparent)]",
  billing: "text-[var(--status-ok)] border-[color-mix(in_oklab,var(--status-ok)_30%,transparent)] bg-[color-mix(in_oklab,var(--status-ok)_10%,transparent)]",
  auth: "text-foreground border-[var(--line-strong)] bg-[var(--elev-2)]",
  plain: "text-muted-foreground border-[var(--line)] bg-[var(--elev-2)]",
}

export function TemplateGallery({ trigger }: { trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [sendingId, setSendingId] = useState<string | null>(null)

  const send = async (tpl: Template) => {
    if (sendingId) return
    setSendingId(tpl.id)
    try {
      const r = await sendTestEmail({ template: tpl.id })
      toast.success(`Sent “${tpl.title}” · ${r.duration_ms}ms`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "send failed")
    } finally {
      setSendingId(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-2xl overflow-hidden border-[var(--line)] bg-card/95 backdrop-blur-md p-0">
        {/* red bloom accent */}
        <div className="pointer-events-none absolute inset-x-0 -top-24 h-48 bg-[radial-gradient(ellipse_at_center,rgba(239,68,68,0.22),transparent_70%)]" />
        <DialogHeader className="relative px-5 pt-5">
          <DialogTitle className="flex items-center gap-2 text-[15px]">
            <Sparkles className="h-4 w-4 text-[var(--accent-red)]" />
            Template gallery
          </DialogTitle>
          <DialogDescription className="text-[12px]">
            Dispatch a synthetic email through the local SMTP sink. Captured instantly in the inbox.
          </DialogDescription>
        </DialogHeader>

        <div className="relative grid grid-cols-1 gap-2.5 p-5 pt-3 md:grid-cols-2 stagger">
          {TEMPLATES.map((tpl) => {
            const busy = sendingId === tpl.id
            return (
              <button
                key={tpl.id}
                type="button"
                disabled={!!sendingId}
                onClick={() => send(tpl)}
                className={cn(
                  "group relative flex items-start gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-background/50 p-3 text-left transition-all duration-200",
                  "hover:!border-[var(--accent-red-border)] hover:-translate-y-[1px] hover:shadow-[0_8px_24px_-16px_rgba(239,68,68,0.45)]",
                  "disabled:opacity-50 disabled:translate-y-0",
                  busy && "!border-[var(--accent-red-border)]",
                )}
              >
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border transition-transform duration-300 group-hover:scale-105",
                    TONE_CLASS[tpl.tone],
                  )}
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : tpl.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] font-semibold">{tpl.title}</span>
                    <span className="mono text-[10px] text-muted-foreground truncate">· {tpl.sender}</span>
                  </div>
                  <p className="mono text-[11px] text-muted-foreground truncate mt-0.5">{tpl.subject}</p>
                  <p className="text-[11px] text-muted-foreground/80 mt-1 leading-snug">{tpl.blurb}</p>
                </div>
                <span className="self-center mono text-[10px] uppercase tracking-wider text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
                  send →
                </span>
              </button>
            )
          })}
        </div>

        <div className="relative flex items-center justify-between border-t border-[var(--line)] bg-[var(--elev-2)]/40 px-5 py-2.5">
          <span className="mono text-[10px] text-muted-foreground">
            POST /emails/send-test · local SMTP sink
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-[11px] press"
            onClick={() => setOpen(false)}
          >
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
