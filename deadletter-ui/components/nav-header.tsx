"use client"

import { useState, useCallback, useEffect } from "react"
import Link from "next/link"
import { useSelectedLayoutSegment } from "next/navigation"
import { Mail, Box, Home, Volume2, VolumeX, Settings, Database, Webhook } from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { useSoundSetting } from "@/components/nav-actions-context"
import { SettingsDialog } from "@/components/settings"
import { fetchHealth } from "@/lib/api/client"
import type { HealthResponse } from "@/lib/api/types"
import { getAppVersion } from "@/lib/app-version"

const NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/emails", label: "Email", icon: Mail },
  { href: "/kafka", label: "Kafka", icon: Box },
  { href: "/redis", label: "Redis", icon: Database },
  { href: "/webhooks", label: "Webhooks", icon: Webhook },
] as const

export function NavHeader() {
  const appVersion = getAppVersion()
  const segment = useSelectedLayoutSegment()
  const { soundEnabled, setSoundEnabled } = useSoundSetting()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)

  const refreshHealth = useCallback(async () => {
    try {
      const data = await fetchHealth()
      setHealth(data)
      setHealthError(null)
    } catch (error) {
      setHealthError(error instanceof Error ? error.message : "failed to load health")
    }
  }, [])

  useEffect(() => {
    void refreshHealth()
  }, [refreshHealth])

  // segment is null for "/", "emails" for "/emails", "kafka" for "/kafka", etc.
  const activeHref = segment ? `/${segment}` : "/"

  const isActive = (href: string) => activeHref === href
  const versionLabel = health?.version ?? appVersion

  return (
    <>
      <header className="shrink-0 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 z-50 relative">
        <div className="flex items-center justify-between h-12 px-4">
          <div className="flex items-center gap-6">
            <Link href="/" draggable={false} className="flex items-center gap-2 select-none hover:opacity-80 transition-opacity">
              <span className="text-lg">📮</span>
              <span className="text-sm font-semibold text-foreground">deadLetter</span>
              <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                {versionLabel}
              </Badge>
            </Link>

            <nav className="flex items-center gap-1" aria-label="Main navigation">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={isActive(href) ? "page" : undefined}
                  draggable={false}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium select-none transition-colors",
                    isActive(href)
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </Link>
              ))}
            </nav>
          </div>

          <TooltipProvider delayDuration={200}>
            <div className="flex items-center gap-0.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={cn(
                      "h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors",
                      soundEnabled && "text-foreground bg-muted/50",
                    )}
                    onClick={() => setSoundEnabled((prev) => !prev)}
                    aria-label={soundEnabled ? "Mute sounds" : "Enable sounds"}
                  >
                    {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-xs">
                  {soundEnabled ? "Mute sounds" : "Enable sounds"}
                </TooltipContent>
              </Tooltip>

              <ThemeToggle />

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                    onClick={() => { setSettingsOpen(true); refreshHealth() }}
                  >
                    <Settings className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-xs">
                  Settings
                </TooltipContent>
              </Tooltip>
            </div>
          </TooltipProvider>
        </div>
      </header>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        health={health}
        healthError={healthError}
        onRefreshHealth={refreshHealth}
        emailCount={health?.emails?.total ?? 0}
        soundEnabled={soundEnabled}
        onToggleSound={setSoundEnabled}
      />
    </>
  )
}
