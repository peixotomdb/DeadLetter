"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Send, X, Plus, Trash2 } from "lucide-react"
import { cn } from "@/lib/utils"

type ProduceDialogProps = {
  open: boolean
  onClose: () => void
  topic: string
  onProduce: (key: string, value: string, headers: Record<string, string>) => Promise<void>
}

export function ProduceDialog({ open, onClose, topic, onProduce }: ProduceDialogProps) {
  const [key, setKey] = useState("")
  const [value, setValue] = useState("")
  const [headers, setHeaders] = useState<{ key: string; value: string }[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!open) return null

  const handleSubmit = async () => {
    setSending(true)
    setError(null)
    try {
      const hdrs: Record<string, string> = {}
      headers.forEach((h) => { if (h.key) hdrs[h.key] = h.value })
      await onProduce(key, value, hdrs)
      setKey("")
      setValue("")
      setHeaders([])
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to produce message")
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-xl border bg-card shadow-lg">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Produce Message</h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">Topic: <span className="font-mono">{topic}</span></p>
          </div>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Key</Label>
            <Input
              className="font-mono text-xs h-8"
              placeholder="Message key (optional)"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Value</Label>
            <textarea
              className="w-full rounded-md border bg-background font-mono text-xs p-2.5 min-h-[120px] resize-y focus:outline-none focus:ring-2 focus:ring-ring"
              placeholder='{"event": "test", "data": {}}'
              value={value}
              onChange={(e) => setValue(e.target.value)}
              rows={5}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">Headers</Label>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 text-[11px] gap-1"
                onClick={() => setHeaders([...headers, { key: "", value: "" }])}
              >
                <Plus className="h-3 w-3" /> Add
              </Button>
            </div>
            {headers.map((h, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  className="font-mono text-xs h-7 flex-1"
                  placeholder="Header key"
                  value={h.key}
                  onChange={(e) => {
                    const next = [...headers]
                    next[i] = { ...next[i], key: e.target.value }
                    setHeaders(next)
                  }}
                />
                <Input
                  className="font-mono text-xs h-7 flex-1"
                  placeholder="Header value"
                  value={h.value}
                  onChange={(e) => {
                    const next = [...headers]
                    next[i] = { ...next[i], value: e.target.value }
                    setHeaders(next)
                  }}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-destructive"
                  onClick={() => setHeaders(headers.filter((_, j) => j !== i))}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            ))}
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t">
          <Button variant="ghost" size="sm" className="text-xs" onClick={onClose}>Cancel</Button>
          <Button
            size="sm"
            className="text-xs gap-1.5"
            disabled={!value.trim() || sending}
            onClick={handleSubmit}
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? "Sending..." : "Produce"}
          </Button>
        </div>
      </div>
    </div>
  )
}
