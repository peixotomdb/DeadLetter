"use client"

import { useState, useCallback, useEffect } from "react"
import Link from "next/link"
import { useSelectedLayoutSegment } from "next/navigation"
import {
  Mail,
  Box,
  Home,
  Volume2,
  VolumeX,
  Settings as SettingsIcon,
  Database,
  Webhook,
} from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { useSoundSetting } from "@/components/nav-actions-context"
import { SettingsDialog } from "@/components/settings"
import { fetchHealth } from "@/lib/api/client"
import type { HealthResponse } from "@/lib/api/types"
import { getAppVersion } from "@/lib/app-version"

const NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home, segment: null },
  { href: "/emails", label: "Email", icon: Mail, segment: "emails" },
  { href: "/kafka", label: "Kafka", icon: Box, segment: "kafka" },
  { href: "/redis", label: "Redis", icon: Database, segment: "redis" },
  { href: "/webhooks", label: "Webhooks", icon: Webhook, segment: "webhooks" },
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
    const t = setInterval(refreshHealth, 30_000)
    return () => clearInterval(t)
  }, [refreshHealth])

  const versionLabel = health?.version ?? appVersion
  const activeSegment = segment ?? null
  const emailsTotal = health?.metrics?.total_emails ?? 0

  return (
    <>
      <header className="relative z-40 shrink-0 border-b border-border bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
        <div className="flex h-12 items-center justify-between px-4">
          {/* Brand + nav */}
          <div className="flex items-center gap-5">
            <Link
              href="/"
              draggable={false}
              className="group flex items-center gap-2 select-none transition-opacity hover:opacity-85"
            >
              <span className="text-[16px] leading-none select-none transition-transform duration-300 group-hover:-rotate-12 group-hover:scale-110" aria-hidden>📮</span>
              <span className="text-[13px] font-semibold tracking-tight">deadLetter</span>
              <span className="pill !px-1.5 !py-[1px] !text-[9px]">{versionLabel}</span>
            </Link>

            <nav className="flex items-center gap-0.5" aria-label="Main">
              {NAV_ITEMS.map(({ href, label, icon: Icon, segment: seg }) => {
                const active = activeSegment === seg
                return (
                  <Link
                    key={href}
                    href={href}
                    draggable={false}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[12px] font-medium transition-all duration-200 press",
                      active
                        ? "text-[var(--accent-red)] bg-[var(--sidebar-accent)] ring-1 ring-inset ring-[var(--accent-red-border)]"
                        : "text-muted-foreground hover:text-foreground hover:bg-[var(--elev-2)]",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 transition-transform duration-200 group-hover:scale-110" />
                    {label}
                  </Link>
                )
              })}
            </nav>
          </div>

          {/* Right controls */}
          <TooltipProvider delayDuration={200}>
            <div className="flex items-center gap-0.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={cn(
                      "h-8 w-8 text-muted-foreground hover:text-foreground icon-btn",
                      soundEnabled && "text-foreground bg-[var(--elev-2)]",
                    )}
                    onClick={() => setSoundEnabled((prev) => !prev)}
                    aria-label={soundEnabled ? "Mute sounds" : "Enable sounds"}
                  >
                    {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-xs">{soundEnabled ? "Mute" : "Unmute"}</TooltipContent>
              </Tooltip>

              <ThemeToggle />

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="group h-8 w-8 text-muted-foreground hover:text-foreground press"
                    onClick={() => { setSettingsOpen(true); void refreshHealth() }}
                    aria-label="Settings"
                  >
                    <SettingsIcon className="h-4 w-4 icon-spin-hover" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-xs">Settings</TooltipContent>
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
        emailCount={emailsTotal}
        soundEnabled={soundEnabled}
        onToggleSound={setSoundEnabled}
      />
    </>
  )
}
