"use client"

import { useState, useEffect } from "react"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { Info, Mail, RefreshCw, Database, Globe } from "lucide-react"

type SettingsSection = "general" | "smtp" | "replay" | "storage" | "api"

interface ReplayConfig {
  host: string
  port: string
  heloName: string
  timeout: string
}

export function SettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [activeSection, setActiveSection] = useState<SettingsSection>("general")
  const [replayConfig, setReplayConfig] = useState<ReplayConfig>({
    host: "localhost",
    port: "2525",
    heloName: "deadletter",
    timeout: "30",
  })

  // Load replay config from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem("deadletter-replay-config")
    if (saved) {
      try {
        setReplayConfig(JSON.parse(saved))
      } catch (e) {
        console.error("Failed to load replay config", e)
      }
    }
  }, [])

  // Save replay config to localStorage
  const saveReplayConfig = () => {
    localStorage.setItem("deadletter-replay-config", JSON.stringify(replayConfig))
  }

  const sections = [
    { id: "general" as const, label: "General", icon: Info },
    { id: "smtp" as const, label: "SMTP", icon: Mail },
    { id: "replay" as const, label: "Replay", icon: RefreshCw, important: true },
    { id: "storage" as const, label: "Storage", icon: Database },
    { id: "api" as const, label: "API", icon: Globe },
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
<DialogContent
  className="max-w-none min-w-[95vw] sm:min-w-[90vw] md:min-w-[85vw] lg:min-w-[80vw] xl:min-w-[75vw] 2xl:min-w-[70vw] p-0 gap-0">
        <div className="flex m-1 h-full">
          {/* Sidebar */}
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

          {/* Content */}
          <ScrollArea className="flex-1">
            <div className="p-6">
              {/* General Section */}
              {activeSection === "general" && (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-2xl font-semibold mb-1">General</h2>
                    <p className="text-sm text-muted-foreground">Application information and environment</p>
                  </div>
                  <Card className="p-4 space-y-4">
                    <div className="space-y-2">
                      <Label>Application Version</Label>
                      <Input value="1.0.0" readOnly className="bg-muted" />
                    </div>
                    <div className="space-y-2">
                      <Label>Data Directory</Label>
                      <Input value="./data" readOnly className="bg-muted font-mono text-sm" />
                    </div>
                    <div className="space-y-2">
                      <Label>Environment</Label>
                      <Input value="development" readOnly className="bg-muted" />
                    </div>
                    <div className="space-y-2">
                      <Label>Build Time</Label>
                      <Input value={new Date().toISOString()} readOnly className="bg-muted font-mono text-xs" />
                    </div>
                  </Card>
                </div>
              )}

              {/* SMTP Section */}
              {activeSection === "smtp" && (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-2xl font-semibold mb-1">SMTP</h2>
                    <p className="text-sm text-muted-foreground">How deadLetter receives emails</p>
                  </div>
                  <Card className="p-4 space-y-4">
                    <div className="space-y-2">
                      <Label>SMTP Listen Address</Label>
                      <Input value="0.0.0.0" readOnly className="bg-muted font-mono" />
                    </div>
                    <div className="space-y-2">
                      <Label>SMTP Port</Label>
                      <Input value="1025" readOnly className="bg-muted font-mono" />
                    </div>
                    <div className="space-y-2">
                      <Label>Max Message Size</Label>
                      <Input value="10 MB" readOnly className="bg-muted" />
                      <p className="text-xs text-muted-foreground">Future configuration</p>
                    </div>
                    <div className="space-y-2">
                      <Label>Connection Timeout</Label>
                      <Input value="60 seconds" readOnly className="bg-muted" />
                      <p className="text-xs text-muted-foreground">Future configuration</p>
                    </div>
                  </Card>
                </div>
              )}

              {/* Replay Section - Editable */}
              {activeSection === "replay" && (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-2xl font-semibold mb-1 flex items-center gap-2">
                      Replay
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Configure default settings for email replay (saved locally)
                    </p>
                  </div>
                  <Card className="p-4 space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="replay-host">Default Replay Host</Label>
                      <Input
                        id="replay-host"
                        value={replayConfig.host}
                        onChange={(e) => setReplayConfig({ ...replayConfig, host: e.target.value })}
                        placeholder="localhost"
                        className="font-mono"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="replay-port">Default Replay Port</Label>
                      <Input
                        id="replay-port"
                        value={replayConfig.port}
                        onChange={(e) => setReplayConfig({ ...replayConfig, port: e.target.value })}
                        placeholder="2525"
                        className="font-mono"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="helo-name">Default HELO Name</Label>
                      <Input
                        id="helo-name"
                        value={replayConfig.heloName}
                        onChange={(e) => setReplayConfig({ ...replayConfig, heloName: e.target.value })}
                        placeholder="deadletter"
                        className="font-mono"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="timeout">Timeout (seconds)</Label>
                      <Input
                        id="timeout"
                        type="number"
                        value={replayConfig.timeout}
                        onChange={(e) => setReplayConfig({ ...replayConfig, timeout: e.target.value })}
                        placeholder="30"
                      />
                    </div>
                    <Button onClick={saveReplayConfig} className="w-full">
                      Save Configuration
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      These settings are saved locally and will be used when replay functionality is implemented.
                    </p>
                  </Card>
                </div>
              )}

              {/* Storage Section */}
              {activeSection === "storage" && (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-2xl font-semibold mb-1">Storage</h2>
                    <p className="text-sm text-muted-foreground">Where and how emails are stored</p>
                  </div>
                  <Card className="p-4 space-y-4">
                    <div className="space-y-2">
                      <Label>Storage Path</Label>
                      <Input value="./data/emails" readOnly className="bg-muted font-mono text-sm" />
                    </div>
                    <div className="space-y-2">
                      <Label>Emails Stored</Label>
                      <Input value={`${mockEmails.length} messages`} readOnly className="bg-muted" />
                    </div>
                    <div className="space-y-2">
                      <Label>Disk Usage</Label>
                      <Input value="2.4 MB" readOnly className="bg-muted" />
                      <p className="text-xs text-muted-foreground">Approximate size</p>
                    </div>
                  </Card>
                </div>
              )}

              {/* API Section */}
              {activeSection === "api" && (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-2xl font-semibold mb-1">API</h2>
                    <p className="text-sm text-muted-foreground">deadLetter API configuration and status</p>
                  </div>
                  <Card className="p-4 space-y-4">
                    <div className="space-y-2">
                      <Label>API Base URL</Label>
                      <Input value="http://localhost:8025" readOnly className="bg-muted font-mono text-sm" />
                    </div>
                    <div className="space-y-2">
                      <Label>API Status</Label>
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-2 rounded-full bg-green-500" />
                        <span className="text-sm text-muted-foreground">Connected</span>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Last Error</Label>
                      <Input value="None" readOnly className="bg-muted text-muted-foreground" />
                    </div>
                  </Card>
                </div>
              )}
            </div>
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// Mock data reference
const mockEmails = [{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4" }, { id: "5" }]
