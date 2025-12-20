"use client"

import { useEffect, useMemo, useState } from "react"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Card } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { Info, Mail, Database, Globe, RefreshCw } from "lucide-react"
import { toast } from "sonner"

import type { HealthResponse, ReplayConfig } from "@/lib/api/types"
import { updateReplayConfig } from "@/lib/api/client"

const emptyReplay: ReplayConfig = {
  enabled: false,
  host: "localhost",
  port: 1025,
  helo: "deadletter",
  timeout_seconds: 30,
}

type Section = "general" | "smtp" | "storage" | "api" | "replay"

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  health: HealthResponse | null
  healthError: string | null
  onRefreshHealth: () => void
  emailCount: number
  soundEnabled: boolean
  onToggleSound: (enabled: boolean) => void
}

export function SettingsDialog({
  open,
  onOpenChange,
  health,
  healthError,
  onRefreshHealth,
  emailCount,
  soundEnabled,
  onToggleSound,
}: Props) {
  const [activeSection, setActiveSection] = useState<Section>("general")
  const [draftReplay, setDraftReplay] = useState<ReplayConfig>(emptyReplay)
  const [savingReplay, setSavingReplay] = useState(false)

  const replayConfig = health?.replay.config ?? emptyReplay
  const version = health?.version ?? "unknown"

  useEffect(() => {
    if (open) {
      setDraftReplay(replayConfig)
    }
  }, [open, replayConfig])

  const sections = useMemo(
    () => [
      { id: "general" as Section, label: "General", icon: Info },
      { id: "smtp" as Section, label: "SMTP", icon: Mail },
      { id: "storage" as Section, label: "Storage", icon: Database },
      { id: "api" as Section, label: "API", icon: Globe },
      { id: "replay" as Section, label: "Replay", icon: RefreshCw, important: true },
    ],
    [],
  )

  const handleReplaySave = async () => {
    setSavingReplay(true)
    try {
      await updateReplayConfig(draftReplay)
      toast.success("Replay settings saved")
      onRefreshHealth()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save replay settings")
    } finally {
      setSavingReplay(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-none min-w-[95vw] sm:min-w-[90vw] md:min-w-[85vw] lg:min-w-[80vw] xl:min-w-[75vw] 2xl:min-w-[70vw] p-0 gap-0">
        <div className="flex m-1 h-full">
          <div className="w-60 border-r border-border bg-muted/30 p-4">
            <h3 className="text-sm font-semibold mb-3 px-2">Settings</h3>
            <nav className="space-y-1">
              {sections.map((section) => {
                const Icon = section.icon
                return (
                  <button
                    key={section.id}
                    onClick={() => setActiveSection(section.id)}
                    className={cn(
                      "w-full flex items-center gap-2 px-2 py-1.5 rounded text-sm transition-colors",
                      activeSection === section.id
                        ? "bg-background text-foreground font-medium"
                        : "text-muted-foreground hover:text-foreground hover:bg-background/50",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {section.label}
                    {section.important && <span className="ml-auto text-xs">⭐</span>}
                  </button>
                )
              })}
            </nav>
          </div>

          <ScrollArea className="flex-1">
            <div className="p-6 space-y-6">
              {healthError && <div className="text-sm text-destructive">{healthError}</div>}

              {activeSection === "general" && (
                <Card className="p-4 space-y-3">
                  <div>
                    <h2 className="text-xl font-semibold">General</h2>
                    <p className="text-sm text-muted-foreground">Application info reported by the backend</p>
                  </div>
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <InfoField label="Version" value={version} />
                    <InfoField label="Uptime" value={`${health?.uptime_seconds ?? 0}s`} />
                    <InfoField label="Data directory" value={health?.storage.data_dir ?? "n/a"} mono />
                    <InfoField label="HTTP API" value={health?.http.addr ?? "n/a"} mono />
                    <InfoField label="SMTP" value={health?.smtp.addr ?? "n/a"} mono />
                    <InfoField label="Captured emails" value={emailCount.toString()} />
                    <InfoField label="Total bytes" value={`${health?.metrics.total_bytes ?? 0}`} />
                  </div>
                  <div className="flex items-center justify-between border rounded-md p-3">
                    <div>
                      <p className="text-sm font-medium">Sound feedback</p>
                      <p className="text-xs text-muted-foreground">Tiny ticks/pops when new events arrive.</p>
                    </div>
                    <Switch checked={soundEnabled} onCheckedChange={onToggleSound} />
                  </div>
                  {health?.timeline?.length ? (
                    <div className="space-y-1 text-sm">
                      <p className="text-xs uppercase text-muted-foreground">Recent activity</p>
                      <ul className="list-disc list-inside space-y-1">
                        {health.timeline.map((event, idx) => (
                          <li key={idx} className="text-muted-foreground">
                            {event}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </Card>
              )}

              {activeSection === "smtp" && (
                <Card className="p-4 space-y-3">
                  <h2 className="text-xl font-semibold">SMTP listener</h2>
                  <InfoField label="Address" value={health?.smtp.addr ?? "n/a"} mono />
                  <InfoField label="Status" value={health?.smtp.status ?? "unknown"} />
                </Card>
              )}

              {activeSection === "storage" && (
                <Card className="p-4 space-y-3">
                  <h2 className="text-xl font-semibold">Storage</h2>
                  <InfoField label="Path" value={health?.storage.data_dir ?? "n/a"} mono />
                  <p className="text-xs text-muted-foreground">Files live in daily folders with .eml/.json.</p>
                </Card>
              )}

              {activeSection === "api" && (
                <Card className="p-4 space-y-3">
                  <h2 className="text-xl font-semibold">HTTP API</h2>
                  <InfoField label="Address" value={health?.http.addr ?? "n/a"} mono />
                  <InfoField label="Status" value={health?.http.status ?? "unknown"} />
                </Card>
              )}

              {activeSection === "replay" && (
                <Card className="p-4 space-y-4">
                  <div>
                    <h2 className="text-xl font-semibold flex items-center gap-2">Replay configuration</h2>
                    <p className="text-sm text-muted-foreground">
                      Define how captured emails are resent to an external SMTP server. Changes are stored in the backend.
                    </p>
                  </div>
                  <div className="flex items-center justify-between border rounded-md p-3">
                    <div>
                      <p className="text-sm font-medium">Replay enabled</p>
                      <p className="text-xs text-muted-foreground">Backend must allow replay before any action is possible</p>
                    </div>
                    <Switch checked={draftReplay.enabled} onCheckedChange={(checked) => setDraftReplay({ ...draftReplay, enabled: checked })} />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Host</Label>
                      <Input value={draftReplay.host} onChange={(e) => setDraftReplay({ ...draftReplay, host: e.target.value })} className="font-mono" />
                    </div>
                    <div className="space-y-2">
                      <Label>Port</Label>
                      <Input type="number" value={draftReplay.port} onChange={(e) => setDraftReplay({ ...draftReplay, port: Number(e.target.value) })} />
                    </div>
                    <div className="space-y-2">
                      <Label>HELO</Label>
                      <Input value={draftReplay.helo} onChange={(e) => setDraftReplay({ ...draftReplay, helo: e.target.value })} className="font-mono" />
                    </div>
                    <div className="space-y-2">
                      <Label>Timeout (seconds)</Label>
                      <Input
                        type="number"
                        value={draftReplay.timeout_seconds}
                        onChange={(e) => setDraftReplay({ ...draftReplay, timeout_seconds: Number(e.target.value) })}
                      />
                    </div>
                  </div>
                  <Button onClick={handleReplaySave} disabled={savingReplay}>
                    {savingReplay ? "Saving…" : "Save replay settings"}
                  </Button>
                </Card>
              )}
            </div>
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function InfoField({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className={cn("text-sm", mono && "font-mono")}>{value}</div>
    </div>
  )
}
