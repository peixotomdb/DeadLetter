"use client";

import type React from "react";

import { useEffect, useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TooltipProvider,
} from "@/components/ui/tooltip";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  Settings,
  X,
  Volume2,
  Activity,
  Clock,
  HardDrive,
  RefreshCw,
  Timer,
  Mail,
  Globe,
  Database,
} from "lucide-react";
import { toast } from "sonner";

import type { HealthResponse, ReplayConfig } from "@/lib/api/types";
import {
  runRetentionCleanup,
  updateReplayConfig,
  updateRetentionConfig,
} from "@/lib/api/client";

const emptyReplay: ReplayConfig = {
  enabled: false,
  host: "localhost",
  port: 1025,
  helo: "deadletter",
  timeout_seconds: 30,
};

type RetentionUnit = "minutes" | "hours" | "days";

const retentionUnitMultipliers: Record<RetentionUnit, number> = {
  minutes: 1,
  hours: 60,
  days: 1440,
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  health: HealthResponse | null;
  healthError: string | null;
  onRefreshHealth: () => void;
  emailCount: number;
  soundEnabled: boolean;
  onToggleSound: (enabled: boolean) => void;
};

const tabs = [
  { id: "general", label: "General", icon: Settings },
  { id: "server", label: "Server", icon: Globe },
  { id: "replay", label: "Replay", icon: RefreshCw },
  { id: "retention", label: "Retention", icon: Timer },
] as const;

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
  const [activeTab, setActiveTab] = useState("general");
  const [draftReplay, setDraftReplay] = useState<ReplayConfig>(emptyReplay);
  const [savingReplay, setSavingReplay] = useState(false);
  const [draftRetentionMinutes, setDraftRetentionMinutes] = useState(
    3 * 24 * 60
  );
  const [retentionUnit, setRetentionUnit] = useState<RetentionUnit>("days");
  const [savingRetention, setSavingRetention] = useState(false);
  const [cleanupRunning, setCleanupRunning] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const replayConfig = health?.replay?.config ?? emptyReplay;
  const retentionConfig = health?.retention?.config ?? { minutes: 3 * 24 * 60 };
  const effectiveRetentionMinutes =
    retentionConfig.minutes ??
    (retentionConfig.days ? retentionConfig.days * 24 * 60 : 3 * 24 * 60);
  const version = health?.version ?? "unknown";

  useEffect(() => {
    if (open) {
      setActiveTab("general");
      setDraftReplay(replayConfig);
      setDraftRetentionMinutes(effectiveRetentionMinutes);
      setRetentionUnit(pickRetentionUnit(effectiveRetentionMinutes));
    }
  }, [effectiveRetentionMinutes, open, replayConfig]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // Ignore clicks on select content (portaled outside)
      if (
        target.closest("[data-radix-select-content]") ||
        target.closest('[role="listbox"]')
      ) {
        return;
      }
      if (panelRef.current && !panelRef.current.contains(target)) {
        onOpenChange(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [open, onOpenChange]);

  const retentionMultiplier = retentionUnitMultipliers[retentionUnit];
  const retentionInputValue = Math.max(
    1,
    Math.round(draftRetentionMinutes / retentionMultiplier)
  );

  const handleReplaySave = async () => {
    setSavingReplay(true);
    try {
      await updateReplayConfig(draftReplay);
      toast.success("Replay settings saved");
      onRefreshHealth();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to save replay settings"
      );
    } finally {
      setSavingReplay(false);
    }
  };

  const handleRetentionSave = async () => {
    setSavingRetention(true);
    try {
      await updateRetentionConfig({ minutes: draftRetentionMinutes });
      toast.success(
        `Retention updated — keeping emails for ${formatRetentionDuration(
          draftRetentionMinutes
        )}`
      );
      onRefreshHealth();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save retention"
      );
    } finally {
      setSavingRetention(false);
    }
  };

  const handleRunCleanup = async () => {
    setCleanupRunning(true);
    try {
      const summary = await runRetentionCleanup();
      toast.success(
        summary.count
          ? `Cleanup removed ${summary.count} emails (${formatBytes(
              summary.freed_bytes
            )} freed)`
          : "Cleanup completed — nothing to delete"
      );
      onRefreshHealth();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Cleanup failed");
    } finally {
      setCleanupRunning(false);
    }
  };

  const timeline = health?.timeline ?? [];

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50">
      {/* Subtle backdrop */}
      <div className="absolute inset-0 bg-background/60 backdrop-blur-sm" />

      {/* Settings panel - positioned top right */}
      <div
        ref={panelRef}
        className="absolute right-4 top-4 w-[420px] max-h-[calc(100vh-2rem)] animate-in slide-in-from-top-2 fade-in-0 duration-200"
      >
        <div className="flex flex-col overflow-hidden rounded-2xl border border-border/50 bg-card shadow-2xl shadow-black/10">
          <div className="flex items-center justify-between border-b border-border/50 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-foreground/5">
                <Settings className="h-4 w-4 text-foreground/70" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Settings
                </h2>
                <p className="text-[11px] text-muted-foreground">{version}</p>
              </div>
            </div>

            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
                    onClick={() => onOpenChange(false)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">Close</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>

          {healthError && (
            <div className="bg-destructive/10 px-4 py-2 text-xs text-destructive">
              {healthError}
            </div>
          )}

          {/* Navigation tabs */}
          <div className="flex border-b border-border/50">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "flex flex-1 items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors",
                    isActive
                      ? "border-b-2 border-foreground text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Content area */}
          <div className="max-h-[60vh] overflow-y-auto p-4">
            {/* General Tab */}
            {activeTab === "general" && (
              <div className="space-y-4">
                {/* Stats grid */}
                <div className="grid grid-cols-2 gap-2">
                  <StatCard
                    icon={<Activity className="h-3.5 w-3.5" />}
                    label="Uptime"
                    value={
                      health?.uptime_seconds
                        ? formatDuration(health.uptime_seconds)
                        : "—"
                    }
                  />
                  <StatCard
                    icon={<Mail className="h-3.5 w-3.5" />}
                    label="Emails"
                    value={emailCount.toString()}
                  />
                  <StatCard
                    icon={<HardDrive className="h-3.5 w-3.5" />}
                    label="Storage"
                    value={formatBytes(health?.metrics.total_bytes ?? 0)}
                  />
                  <StatCard
                    icon={<Clock className="h-3.5 w-3.5" />}
                    label="Retention"
                    value={formatRetentionDuration(effectiveRetentionMinutes)}
                  />
                </div>

                {/* Sound toggle */}
                <div className="flex items-center justify-between rounded-xl bg-muted/30 p-3">
                  <div className="flex items-center gap-2.5">
                    <Volume2 className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <p className="text-xs font-medium text-foreground">
                        Sound notifications
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        Play audio for new emails
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={soundEnabled}
                    onCheckedChange={onToggleSound}
                  />
                </div>

                {/* Recent activity */}
                {timeline.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      Recent Activity
                    </p>
                    <div className="space-y-1.5">
                      {timeline.slice(0, 3).map((event, idx) => (
                        <div
                          key={idx}
                          className="flex items-center gap-2 rounded-lg bg-muted/20 px-2.5 py-2 text-xs text-foreground/80"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-accent-foreground/30" />
                          <span className="truncate">{event}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Server Tab */}
            {activeTab === "server" && (
              <div className="space-y-2">
                <ServerRow
                  icon={<Mail className="h-3.5 w-3.5" />}
                  title="SMTP"
                  status={health?.smtp?.status ?? "unknown"}
                  value={health?.smtp?.addr ?? "n/a"}
                />
                <ServerRow
                  icon={<Globe className="h-3.5 w-3.5" />}
                  title="HTTP API"
                  status={health?.http?.status ?? "unknown"}
                  value={health?.http?.addr ?? "n/a"}
                />
                <ServerRow
                  icon={<Database className="h-3.5 w-3.5" />}
                  title="Storage"
                  status="online"
                  value={health?.storage?.data_dir ?? "n/a"}
                />
              </div>
            )}

            {/* Replay Tab */}
            {activeTab === "replay" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between rounded-xl bg-muted/30 p-3">
                  <div className="flex items-center gap-2.5">
                    <RefreshCw className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <p className="text-xs font-medium text-foreground">
                        Replay daemon
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        Forward to SMTP server
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={draftReplay.enabled}
                    onCheckedChange={(checked) =>
                      setDraftReplay({ ...draftReplay, enabled: checked })
                    }
                  />
                </div>

                <div
                  className={cn(
                    "space-y-3",
                    !draftReplay.enabled && "pointer-events-none opacity-50"
                  )}
                >
                  <div className="grid grid-cols-2 gap-3">
                    <FieldInput
                      label="Host"
                      value={draftReplay.host}
                      onChange={(e) =>
                        setDraftReplay({ ...draftReplay, host: e.target.value })
                      }
                      mono
                    />
                    <FieldInput
                      label="Port"
                      type="number"
                      value={draftReplay.port}
                      onChange={(e) =>
                        setDraftReplay({
                          ...draftReplay,
                          port: Number(e.target.value),
                        })
                      }
                    />
                    <FieldInput
                      label="HELO"
                      value={draftReplay.helo}
                      onChange={(e) =>
                        setDraftReplay({ ...draftReplay, helo: e.target.value })
                      }
                      mono
                    />
                    <FieldInput
                      label="Timeout (s)"
                      type="number"
                      value={draftReplay.timeout_seconds}
                      onChange={(e) =>
                        setDraftReplay({
                          ...draftReplay,
                          timeout_seconds: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>

                <Button
                  className="w-full h-9 text-xs"
                  disabled={savingReplay || !draftReplay.enabled}
                  onClick={handleReplaySave}
                >
                  {savingReplay ? "Saving…" : "Save configuration"}
                </Button>
              </div>
            )}

            {/* Retention Tab */}
            {activeTab === "retention" && (
              <div className="space-y-4">
                <div className="flex items-center gap-2.5 rounded-xl bg-muted/30 p-3">
                  <Timer className="h-4 w-4 text-muted-foreground" />
                  <div>
                    <p className="text-xs font-medium text-foreground">
                      Retention policy
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      Auto-delete older messages
                    </p>
                  </div>
                </div>

                <div className="flex gap-2">
                  <div className="flex-1">
                    <Label className="mb-1.5 block text-[10px] text-muted-foreground">
                      Duration
                    </Label>
                    <Input
                      type="number"
                      min={1}
                      value={retentionInputValue}
                      onChange={(e) => {
                        const value = Number(e.target.value);
                        if (Number.isNaN(value)) return;
                        setDraftRetentionMinutes(
                          Math.max(1, Math.round(value * retentionMultiplier))
                        );
                      }}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="w-28">
                    <Label className="mb-1.5 block text-[10px] text-muted-foreground">
                      Unit
                    </Label>
                    <Select
                      value={retentionUnit}
                      onValueChange={(val) =>
                        setRetentionUnit(val as RetentionUnit)
                      }
                    >
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent
                        onPointerDownOutside={(e) => e.preventDefault()}
                        onInteractOutside={(e) => e.preventDefault()}
                      >
                        <SelectItem value="minutes">minutes</SelectItem>
                        <SelectItem value="hours">hours</SelectItem>
                        <SelectItem value="days">days</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="rounded-lg bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
                  Current:{" "}
                  <span className="font-medium text-foreground">
                    {formatRetentionDuration(effectiveRetentionMinutes)}
                  </span>
                </div>

                <Button
                  className="w-full h-9 text-xs"
                  disabled={savingRetention}
                  onClick={handleRetentionSave}
                >
                  {savingRetention ? "Saving…" : "Save retention policy"}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl bg-muted/30 p-2.5">
      <div className="mb-1 flex items-center gap-1.5 text-muted-foreground">
        {icon}
        <span className="text-[10px]">{label}</span>
      </div>
      <p className="font-mono text-sm font-medium text-foreground">{value}</p>
    </div>
  );
}

function ServerRow({
  icon,
  title,
  status,
  value,
}: {
  icon: React.ReactNode;
  title: string;
  status: string;
  value: string;
}) {
  const isOnline = status === "online" || status === "listening";
  return (
    <div className="flex items-center justify-between rounded-xl bg-muted/30 p-3">
      <div className="flex items-center gap-2.5">
        {icon}
        <span className="text-xs font-medium text-foreground">{title}</span>
      </div>
      <div className="flex items-center gap-2">
        <code className="text-[11px] text-muted-foreground font-mono">
          {value}
        </code>
        <span
          className={cn(
            "h-2 w-2 rounded-full",
            isOnline ? "bg-emerald-500" : "bg-amber-500"
          )}
        />
      </div>
    </div>
  );
}

function FieldInput({
  label,
  value,
  onChange,
  type = "text",
  mono = false,
}: {
  label: string;
  value: string | number;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  type?: "text" | "number";
  mono?: boolean;
}) {
  return (
    <div>
      <Label className="mb-1.5 block text-[10px] text-muted-foreground">
        {label}
      </Label>
      <Input
        type={type}
        value={value}
        onChange={onChange}
        className={cn("h-9 text-xs", mono && "font-mono")}
      />
    </div>
  );
}

function pickRetentionUnit(totalMinutes: number): RetentionUnit {
  if (totalMinutes >= 1440 && totalMinutes % 1440 === 0) {
    return "days";
  }
  if (totalMinutes >= 60 && totalMinutes % 60 === 0) {
    return "hours";
  }
  return "minutes";
}

function formatRetentionDuration(totalMinutes: number): string {
  if (totalMinutes >= 1440 && totalMinutes % 1440 === 0) {
    const days = totalMinutes / 1440;
    return `${days} day${days === 1 ? "" : "s"}`;
  }
  if (totalMinutes >= 60 && totalMinutes % 60 === 0) {
    const hours = totalMinutes / 60;
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }
  return `${totalMinutes} minute${totalMinutes === 1 ? "" : "s"}`;
}

function formatBytes(bytes: number) {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${Number.parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${
    sizes[i]
  }`;
}
