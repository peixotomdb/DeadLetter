"use client";

import type React from "react";

import { useEffect, useState, useRef, useCallback } from "react";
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
import { getAppVersion } from "@/lib/app-version";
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
  Box,
  Network,
  Shield,
  Key,
  Link,
  Webhook,
  Eye,
  EyeOff,
  Send,
  Download,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";

import type { HealthResponse, ReplayConfig } from "@/lib/api/types";
import {
  runRetentionCleanup,
  updateReplayConfig,
  updateRetentionConfig,
} from "@/lib/api/client";
import { fetchKafkaConfig, updateKafkaConfig } from "@/lib/api/kafka-client";
import type { KafkaConfig } from "@/lib/api/kafka-types";
import { fetchRedisConfig, updateRedisConfig } from "@/lib/api/redis-client";
import type { RedisConfig } from "@/lib/api/redis-types";
import { fetchWebhookConfig, updateWebhookConfig } from "@/lib/api/webhook-client";
import type { WebhookConfig } from "@/lib/api/webhook-types";
import {
  applyUpdate,
  checkForUpdates,
  type UpdateCheckResponse,
} from "@/lib/api/update-client";

const emptyReplay: ReplayConfig = {
  enabled: false,
  host: "localhost",
  port: 1025,
  helo: "deadletter",
  timeout_seconds: 30,
};

const emptyKafkaConfig: KafkaConfig = {
  brokers: [],
  sasl: { enabled: false, mechanism: "PLAIN", username: "", password: "" },
  tls: { enabled: false, insecure_skip_verify: false },
  schema_registry_url: "",
};

const emptyRedisConfig: RedisConfig = {
  addr: "localhost:6379",
  password: "",
  db: 0,
};

const emptyWebhookConfig: WebhookConfig = {
  forward: {
    enabled: false,
    target_url: "",
    timeout_seconds: 30,
    retry_count: 0,
    retry_delay_ms: 1000,
  },
  response: {
    status_code: 200,
    body: '{"status":"ok"}',
  },
  verification_secret: "",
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
  { id: "email", label: "Email", icon: Mail },
  { id: "kafka", label: "Kafka", icon: Box },
  { id: "redis", label: "Redis", icon: Database },
  { id: "webhooks", label: "Webhooks", icon: Webhook },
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

  // Kafka state
  const [draftKafka, setDraftKafka] = useState<KafkaConfig>(emptyKafkaConfig);
  const [savingKafka, setSavingKafka] = useState(false);
  const [testingKafka, setTestingKafka] = useState(false);
  const [kafkaConnectionStatus, setKafkaConnectionStatus] = useState<
    "idle" | "connected" | "disconnected"
  >("idle");

  // Redis state
  const [draftRedis, setDraftRedis] = useState<RedisConfig>(emptyRedisConfig);
  const [savingRedis, setSavingRedis] = useState(false);
  const [testingRedis, setTestingRedis] = useState(false);
  const [redisConnectionStatus, setRedisConnectionStatus] = useState<
    "idle" | "connected" | "disconnected"
  >("idle");

  // Webhook state
  const [draftWebhook, setDraftWebhook] = useState<WebhookConfig>(emptyWebhookConfig);
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);

  // Update state
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResponse | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateInstalled, setUpdateInstalled] = useState(false);

  const replayConfig = health?.replay?.config ?? emptyReplay;
  const retentionConfig = health?.retention?.config ?? { minutes: 3 * 24 * 60 };
  const effectiveRetentionMinutes =
    retentionConfig.minutes ??
    (retentionConfig.days ? retentionConfig.days * 24 * 60 : 3 * 24 * 60);
  const version = health?.version ?? getAppVersion();

  useEffect(() => {
    if (!open) return;
    setActiveTab("general");
    setDraftReplay(replayConfig);
    setDraftRetentionMinutes(effectiveRetentionMinutes);
    setRetentionUnit(pickRetentionUnit(effectiveRetentionMinutes));
    setKafkaConnectionStatus("idle");
    setRedisConnectionStatus("idle");
    setShowWebhookSecret(false);
    setUpdateInfo(null);
    setUpdateError(null);
    setUpdateInstalled(false);
    fetchWebhookConfig()
      .then((data) => setDraftWebhook(data.config))
      .catch(() => setDraftWebhook(emptyWebhookConfig));
    fetchKafkaConfig()
      .then((res) => setDraftKafka(res.config))
      .catch(() => setDraftKafka(emptyKafkaConfig));
    fetchRedisConfig()
      .then((res) => setDraftRedis(res.config))
      .catch(() => setDraftRedis(emptyRedisConfig));
    // Intentionally only run when `open` flips — avoid overwriting drafts on health refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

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

  const handleKafkaTestConnection = useCallback(async () => {
    setTestingKafka(true);
    setKafkaConnectionStatus("idle");
    try {
      const res = await fetchKafkaConfig();
      setDraftKafka(res.config);
      setKafkaConnectionStatus(res.connected ? "connected" : "disconnected");
      if (res.connected) toast.success("Kafka connection verified");
      else toast.error("Kafka cluster unreachable");
    } catch (error) {
      setKafkaConnectionStatus("disconnected");
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to connect to Kafka"
      );
    } finally {
      setTestingKafka(false);
    }
  }, []);

  const handleKafkaSave = async () => {
    setSavingKafka(true);
    try {
      await updateKafkaConfig(draftKafka);
      toast.success("Kafka configuration saved");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to save Kafka configuration"
      );
    } finally {
      setSavingKafka(false);
    }
  };

  const handleRedisTestConnection = useCallback(async () => {
    setTestingRedis(true);
    setRedisConnectionStatus("idle");
    try {
      const result = await fetchRedisConfig();
      setDraftRedis(result.config);
      setRedisConnectionStatus(result.connected ? "connected" : "disconnected");
      if (result.connected) {
        toast.success("Redis connection verified");
      } else {
        toast.error("Redis is not reachable");
      }
    } catch (error) {
      setRedisConnectionStatus("disconnected");
      toast.error(
        error instanceof Error ? error.message : "Failed to connect to Redis"
      );
    } finally {
      setTestingRedis(false);
    }
  }, []);

  const handleRedisSave = async () => {
    setSavingRedis(true);
    try {
      const result = await updateRedisConfig(draftRedis);
      setRedisConnectionStatus(result.connected ? "connected" : "disconnected");
      toast.success("Redis configuration saved");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to save Redis configuration"
      );
    } finally {
      setSavingRedis(false);
    }
  };

  const handleCheckUpdate = useCallback(async () => {
    setCheckingUpdate(true);
    setUpdateError(null);
    try {
      const info = await checkForUpdates();
      setUpdateInfo(info);
      if (!info.update_available) {
        toast.success(`Up to date — running ${info.current || "latest"}`);
      } else {
        toast.info(`Update available: ${info.latest}`);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Update check failed";
      setUpdateError(msg);
      toast.error(msg);
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  const handleInstallUpdate = useCallback(async () => {
    setInstallingUpdate(true);
    setUpdateError(null);
    try {
      const result = await applyUpdate();
      if (result.ok && result.restart_required) {
        setUpdateInstalled(true);
        toast.success(
          `Installed ${result.to}. Restart deadletter to activate.`,
          { duration: 8000 }
        );
      } else if (result.ok) {
        toast.success("Already on the latest version");
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Update install failed";
      setUpdateError(msg);
      toast.error(msg);
    } finally {
      setInstallingUpdate(false);
    }
  }, []);

  const handleWebhookSave = async () => {
    setSavingWebhook(true);
    try {
      const result = await updateWebhookConfig(draftWebhook);
      setDraftWebhook(result);
      toast.success("Webhook configuration saved");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to save webhook configuration"
      );
    } finally {
      setSavingWebhook(false);
    }
  };

  const timeline = health?.timeline ?? [];

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-background/70 backdrop-blur-sm" />

      <div
        ref={panelRef}
        className="relative w-full max-w-[820px] h-[min(640px,calc(100vh-2rem))] animate-in fade-in-0 zoom-in-[0.98] duration-150"
      >
        <div className="flex h-full overflow-hidden rounded-[var(--radius-card)] border border-border bg-card shadow-2xl shadow-black/40">
          {/* Left rail — tabs */}
          <div className="flex w-[180px] shrink-0 flex-col border-r border-border bg-[var(--elev-2)]/40">
            <div className="flex items-center gap-2 px-4 py-4">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent-red)] text-[var(--primary-foreground)]">
                <Settings className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold leading-tight">Settings</p>
                <p className="mono text-[10px] text-muted-foreground">{version}</p>
              </div>
            </div>
            <nav className="flex-1 space-y-0.5 px-2">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-[12px] font-medium transition-colors",
                      isActive
                        ? "bg-[var(--sidebar-accent)] text-[var(--accent-red)] ring-1 ring-inset ring-[var(--accent-red-border)]"
                        : "text-muted-foreground hover:text-foreground hover:bg-[var(--elev-2)]",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right — content */}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
              <h3 className="text-[13px] font-semibold capitalize">{activeTab}</h3>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-7 w-7 rounded-md text-muted-foreground hover:text-foreground"
                      onClick={() => onOpenChange(false)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Close (Esc)</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>

            {healthError && (
              <div className="shrink-0 border-b border-[var(--status-err)]/30 bg-[var(--status-err)]/10 px-5 py-2 text-[11px] text-[var(--status-err)]">
                {healthError}
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto p-5">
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

                {/* Updates */}
                <SectionHeader icon={<Download className="h-3.5 w-3.5" />} title="Updates" />
                <div className="space-y-3 rounded-xl border border-border/40 bg-muted/20 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-foreground">
                        deadletter{" "}
                        <span className="mono text-muted-foreground">{version}</span>
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {updateInfo?.update_available
                          ? `New release available: ${updateInfo.latest}`
                          : updateInfo
                          ? "You're on the latest release."
                          : "Check GitHub for a newer binary and swap it in place."}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 shrink-0 text-xs"
                      disabled={checkingUpdate || installingUpdate}
                      onClick={handleCheckUpdate}
                    >
                      <RefreshCw
                        className={cn(
                          "mr-1.5 h-3 w-3",
                          checkingUpdate && "animate-spin"
                        )}
                      />
                      {checkingUpdate ? "Checking..." : "Check for updates"}
                    </Button>
                  </div>

                  {updateInfo?.update_available && !updateInstalled && (
                    <Button
                      className="h-9 w-full text-xs"
                      disabled={installingUpdate}
                      onClick={handleInstallUpdate}
                    >
                      <Download
                        className={cn(
                          "mr-1.5 h-3.5 w-3.5",
                          installingUpdate && "animate-pulse"
                        )}
                      />
                      {installingUpdate
                        ? `Installing ${updateInfo.latest}...`
                        : `Install ${updateInfo.latest}`}
                    </Button>
                  )}

                  {updateInstalled && (
                    <div className="flex items-start gap-2 rounded-lg border border-[var(--status-ok)]/30 bg-[var(--status-ok)]/10 px-3 py-2 text-[11px] text-[var(--status-ok)]">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        Installed — restart deadletter to finish the upgrade.
                      </span>
                    </div>
                  )}

                  {updateError && (
                    <div className="flex items-start gap-2 rounded-lg border border-[var(--status-err)]/30 bg-[var(--status-err)]/10 px-3 py-2 text-[11px] text-[var(--status-err)]">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="break-words">{updateError}</span>
                    </div>
                  )}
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

            {/* Email Tab */}
            {activeTab === "email" && (
              <div className="space-y-4">
                <SectionHeader icon={<Globe className="h-3.5 w-3.5" />} title="Server Status" />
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

                <SectionHeader icon={<RefreshCw className="h-3.5 w-3.5" />} title="Replay" />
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
                  {savingReplay ? "Saving..." : "Save configuration"}
                </Button>

                <SectionHeader icon={<Timer className="h-3.5 w-3.5" />} title="Retention" />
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
                  {savingRetention ? "Saving..." : "Save retention policy"}
                </Button>
              </div>
            )}

            {/* Kafka Tab */}
            {activeTab === "kafka" && (
              <div className="space-y-4">
                {/* Cluster Connection */}
                <div className="space-y-3">
                  <SectionHeader icon={<Network className="h-3.5 w-3.5" />} title="Cluster Connection" />

                  <div className="rounded-xl border border-border/40 bg-muted/20 p-3 space-y-3">
                    <div>
                      <Label className="mb-1.5 block text-[10px] text-muted-foreground">
                        Brokers
                      </Label>
                      <Input
                        type="text"
                        placeholder="broker1:9092, broker2:9092"
                        value={draftKafka.brokers.join(", ")}
                        onChange={(e) =>
                          setDraftKafka({
                            ...draftKafka,
                            brokers: e.target.value
                              .split(",")
                              .map((b) => b.trim())
                              .filter(Boolean),
                          })
                        }
                        className="h-9 text-xs font-mono"
                      />
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        Comma-separated list of broker addresses
                      </p>
                    </div>
                  </div>
                </div>

                {/* SASL Authentication */}
                <div className="space-y-3">
                  <SectionHeader icon={<Key className="h-3.5 w-3.5" />} title="SASL Authentication" />

                  <div className="rounded-xl border border-border/40 bg-muted/20 p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <Shield className="h-4 w-4 text-muted-foreground" />
                        <div>
                          <p className="text-xs font-medium text-foreground">
                            Enable SASL
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            Authenticate with the cluster
                          </p>
                        </div>
                      </div>
                      <Switch
                        checked={draftKafka.sasl.enabled}
                        onCheckedChange={(checked) =>
                          setDraftKafka({
                            ...draftKafka,
                            sasl: { ...draftKafka.sasl, enabled: checked },
                          })
                        }
                      />
                    </div>

                    <div
                      className={cn(
                        "space-y-3",
                        !draftKafka.sasl.enabled && "pointer-events-none opacity-50"
                      )}
                    >
                      <div>
                        <Label className="mb-1.5 block text-[10px] text-muted-foreground">
                          Mechanism
                        </Label>
                        <Select
                          value={draftKafka.sasl.mechanism}
                          onValueChange={(val) =>
                            setDraftKafka({
                              ...draftKafka,
                              sasl: { ...draftKafka.sasl, mechanism: val },
                            })
                          }
                        >
                          <SelectTrigger className="h-9 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent
                            onPointerDownOutside={(e) => e.preventDefault()}
                            onInteractOutside={(e) => e.preventDefault()}
                          >
                            <SelectItem value="PLAIN">PLAIN</SelectItem>
                            <SelectItem value="SCRAM-SHA-256">SCRAM-SHA-256</SelectItem>
                            <SelectItem value="SCRAM-SHA-512">SCRAM-SHA-512</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <FieldInput
                          label="Username"
                          value={draftKafka.sasl.username}
                          onChange={(e) =>
                            setDraftKafka({
                              ...draftKafka,
                              sasl: { ...draftKafka.sasl, username: e.target.value },
                            })
                          }
                          mono
                        />
                        <FieldInput
                          label="Password"
                          value={draftKafka.sasl.password}
                          onChange={(e) =>
                            setDraftKafka({
                              ...draftKafka,
                              sasl: { ...draftKafka.sasl, password: e.target.value },
                            })
                          }
                          type="password"
                          mono
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* TLS */}
                <div className="space-y-3">
                  <SectionHeader icon={<Shield className="h-3.5 w-3.5" />} title="TLS Encryption" />

                  <div className="rounded-xl border border-border/40 bg-muted/20 p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <Shield className="h-4 w-4 text-muted-foreground" />
                        <div>
                          <p className="text-xs font-medium text-foreground">
                            Enable TLS
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            Encrypt broker connections
                          </p>
                        </div>
                      </div>
                      <Switch
                        checked={draftKafka.tls.enabled}
                        onCheckedChange={(checked) =>
                          setDraftKafka({
                            ...draftKafka,
                            tls: { ...draftKafka.tls, enabled: checked },
                          })
                        }
                      />
                    </div>

                    <div
                      className={cn(
                        "flex items-center justify-between",
                        !draftKafka.tls.enabled && "pointer-events-none opacity-50"
                      )}
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="h-4 w-4" />
                        <div>
                          <p className="text-xs font-medium text-foreground">
                            Skip TLS verification
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            Insecure — for development only
                          </p>
                        </div>
                      </div>
                      <Switch
                        checked={draftKafka.tls.insecure_skip_verify}
                        onCheckedChange={(checked) =>
                          setDraftKafka({
                            ...draftKafka,
                            tls: { ...draftKafka.tls, insecure_skip_verify: checked },
                          })
                        }
                      />
                    </div>
                  </div>
                </div>

                {/* Schema Registry */}
                <div className="space-y-3">
                  <SectionHeader icon={<Link className="h-3.5 w-3.5" />} title="Schema Registry" />

                  <div className="rounded-xl border border-border/40 bg-muted/20 p-3">
                    <div>
                      <Label className="mb-1.5 block text-[10px] text-muted-foreground">
                        Registry URL
                      </Label>
                      <Input
                        type="text"
                        placeholder="http://localhost:8081"
                        value={draftKafka.schema_registry_url}
                        onChange={(e) =>
                          setDraftKafka({
                            ...draftKafka,
                            schema_registry_url: e.target.value,
                          })
                        }
                        className="h-9 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Connection status indicator */}
                {kafkaConnectionStatus !== "idle" && (
                  <div
                    className={cn(
                      "flex items-center gap-2 rounded-lg px-3 py-2 text-[11px]",
                      kafkaConnectionStatus === "connected"
                        ? "border border-[var(--status-ok)]/30 bg-[var(--status-ok)]/10 text-[var(--status-ok)]"
                        : "border border-[var(--status-err)]/30 bg-[var(--status-err)]/10 text-[var(--status-err)]"
                    )}
                  >
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        kafkaConnectionStatus === "connected"
                          ? "bg-[var(--status-ok)]"
                          : "bg-[var(--status-err)]"
                      )}
                    />
                    {kafkaConnectionStatus === "connected"
                      ? "Connected to Kafka cluster"
                      : "Unable to connect to Kafka cluster"}
                  </div>
                )}

                {/* Action buttons */}
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1 h-9 text-xs"
                    disabled={testingKafka}
                    onClick={handleKafkaTestConnection}
                  >
                    {testingKafka ? "Testing..." : "Test Connection"}
                  </Button>
                  <Button
                    className="flex-1 h-9 text-xs"
                    disabled={savingKafka}
                    onClick={handleKafkaSave}
                  >
                    {savingKafka ? "Saving..." : "Save configuration"}
                  </Button>
                </div>
              </div>
            )}

            {/* Redis Tab */}
            {activeTab === "redis" && (
              <div className="space-y-4">
                {/* Connection */}
                <div className="space-y-3">
                  <SectionHeader icon={<Network className="h-3.5 w-3.5" />} title="Connection" />

                  <div className="rounded-xl border border-border/40 bg-muted/20 p-3 space-y-3">
                    <div>
                      <Label className="mb-1.5 block text-[10px] text-muted-foreground">
                        Address
                      </Label>
                      <Input
                        type="text"
                        placeholder="localhost:6379"
                        value={draftRedis.addr}
                        onChange={(e) =>
                          setDraftRedis({ ...draftRedis, addr: e.target.value })
                        }
                        className="h-9 text-xs font-mono"
                      />
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        host:port of the Redis server
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label className="mb-1.5 block text-[10px] text-muted-foreground">
                          Password
                        </Label>
                        <Input
                          type="password"
                          placeholder="(optional)"
                          value={draftRedis.password ?? ""}
                          onChange={(e) =>
                            setDraftRedis({ ...draftRedis, password: e.target.value })
                          }
                          className="h-9 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <Label className="mb-1.5 block text-[10px] text-muted-foreground">
                          Database
                        </Label>
                        <Input
                          type="number"
                          min={0}
                          max={15}
                          value={draftRedis.db}
                          onChange={(e) =>
                            setDraftRedis({ ...draftRedis, db: Number(e.target.value) })
                          }
                          className="h-9 text-xs"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Connection status indicator */}
                {redisConnectionStatus !== "idle" && (
                  <div
                    className={cn(
                      "flex items-center gap-2 rounded-lg px-3 py-2 text-[11px]",
                      redisConnectionStatus === "connected"
                        ? "border border-[var(--status-ok)]/30 bg-[var(--status-ok)]/10 text-[var(--status-ok)]"
                        : "border border-[var(--status-err)]/30 bg-[var(--status-err)]/10 text-[var(--status-err)]"
                    )}
                  >
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        redisConnectionStatus === "connected"
                          ? "bg-[var(--status-ok)]"
                          : "bg-[var(--status-err)]"
                      )}
                    />
                    {redisConnectionStatus === "connected"
                      ? "Connected to Redis"
                      : "Unable to connect to Redis"}
                  </div>
                )}

                {/* Action buttons */}
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1 h-9 text-xs"
                    disabled={testingRedis}
                    onClick={handleRedisTestConnection}
                  >
                    {testingRedis ? "Testing..." : "Test Connection"}
                  </Button>
                  <Button
                    className="flex-1 h-9 text-xs"
                    disabled={savingRedis}
                    onClick={handleRedisSave}
                  >
                    {savingRedis ? "Saving..." : "Save configuration"}
                  </Button>
                </div>
              </div>
            )}

            {/* Webhooks Tab */}
            {activeTab === "webhooks" && (
              <div className="space-y-4">
                {/* Auto-forward */}
                <div className="space-y-3">
                  <SectionHeader icon={<Send className="h-3.5 w-3.5" />} title="Auto-forward" />

                  <div className="rounded-xl border border-border/40 bg-muted/20 p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <Send className="h-4 w-4 text-muted-foreground" />
                        <div>
                          <p className="text-xs font-medium text-foreground">
                            Forward requests
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            Forward each captured webhook to your service
                          </p>
                        </div>
                      </div>
                      <Switch
                        checked={draftWebhook.forward.enabled}
                        onCheckedChange={(checked) =>
                          setDraftWebhook({
                            ...draftWebhook,
                            forward: { ...draftWebhook.forward, enabled: checked },
                          })
                        }
                      />
                    </div>

                    <div
                      className={cn(
                        "space-y-3",
                        !draftWebhook.forward.enabled && "pointer-events-none opacity-50"
                      )}
                    >
                      <div>
                        <Label className="mb-1.5 block text-[10px] text-muted-foreground">
                          Target URL (path will be appended)
                        </Label>
                        <Input
                          type="text"
                          placeholder="http://localhost:3000"
                          value={draftWebhook.forward.target_url}
                          onChange={(e) =>
                            setDraftWebhook({
                              ...draftWebhook,
                              forward: { ...draftWebhook.forward, target_url: e.target.value },
                            })
                          }
                          className="h-9 text-xs font-mono"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <FieldInput
                          label="Timeout (s)"
                          type="number"
                          value={draftWebhook.forward.timeout_seconds}
                          onChange={(e) =>
                            setDraftWebhook({
                              ...draftWebhook,
                              forward: { ...draftWebhook.forward, timeout_seconds: Number(e.target.value) || 30 },
                            })
                          }
                        />
                        <FieldInput
                          label="Retries"
                          type="number"
                          value={draftWebhook.forward.retry_count}
                          onChange={(e) =>
                            setDraftWebhook({
                              ...draftWebhook,
                              forward: { ...draftWebhook.forward, retry_count: Number(e.target.value) || 0 },
                            })
                          }
                        />
                        <FieldInput
                          label="Retry delay (ms)"
                          type="number"
                          value={draftWebhook.forward.retry_delay_ms}
                          onChange={(e) =>
                            setDraftWebhook({
                              ...draftWebhook,
                              forward: { ...draftWebhook.forward, retry_delay_ms: Number(e.target.value) || 1000 },
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Signature Verification */}
                <div className="space-y-3">
                  <SectionHeader icon={<Shield className="h-3.5 w-3.5" />} title="Signature Verification" />

                  <div className="rounded-xl border border-border/40 bg-muted/20 p-3 space-y-3">
                    <div className="flex items-center gap-2.5">
                      <Key className="h-4 w-4 text-muted-foreground" />
                      <div>
                        <p className="text-xs font-medium text-foreground">
                          Standard Webhooks secret
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          Verify incoming signatures (Base64 or plain text)
                        </p>
                      </div>
                    </div>

                    <div className="relative">
                      <Input
                        type={showWebhookSecret ? "text" : "password"}
                        placeholder="WYjlfOHVloHuNSJymgft3hIRmAx4UAKC"
                        value={draftWebhook.verification_secret}
                        onChange={(e) =>
                          setDraftWebhook({
                            ...draftWebhook,
                            verification_secret: e.target.value,
                          })
                        }
                        className="h-9 text-xs font-mono pr-9"
                      />
                      <button
                        type="button"
                        onClick={() => setShowWebhookSecret(!showWebhookSecret)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        {showWebhookSecret ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    <Button
                      variant="outline"
                      className="w-full h-8 text-[11px]"
                      disabled={!draftWebhook.verification_secret}
                      onClick={() => {
                        const current = draftWebhook.verification_secret;
                        // Check if already valid Base64 by trying to decode
                        try {
                          const decoded = atob(current);
                          // If decode succeeds and re-encoding gives the same string, it's already Base64
                          if (btoa(decoded) === current) {
                            toast.info("Secret is already Base64 encoded");
                            return;
                          }
                        } catch {
                          // Not Base64, proceed to encode
                        }
                        const encoded = btoa(current);
                        setDraftWebhook({
                          ...draftWebhook,
                          verification_secret: encoded,
                        });
                        toast.success("Secret encoded to Base64");
                      }}
                    >
                      Encode to Base64
                    </Button>

                    <p className="text-[10px] text-muted-foreground">
                      Leave empty to disable. Enter in plain text or Base64. Verifies{" "}
                      <code className="text-[9px]">Webhook-Id</code>,{" "}
                      <code className="text-[9px]">Webhook-Timestamp</code>,{" "}
                      <code className="text-[9px]">Webhook-Signature</code> headers.
                    </p>
                  </div>
                </div>

                {/* Response */}
                <div className="space-y-3">
                  <SectionHeader icon={<Globe className="h-3.5 w-3.5" />} title="Response to sender" />

                  <div className="rounded-xl border border-border/40 bg-muted/20 p-3">
                    <div className="grid grid-cols-3 gap-3">
                      <FieldInput
                        label="Status code"
                        type="number"
                        value={draftWebhook.response.status_code}
                        onChange={(e) =>
                          setDraftWebhook({
                            ...draftWebhook,
                            response: { ...draftWebhook.response, status_code: Number(e.target.value) || 200 },
                          })
                        }
                      />
                      <div className="col-span-2">
                        <FieldInput
                          label="Body"
                          value={draftWebhook.response.body}
                          onChange={(e) =>
                            setDraftWebhook({
                              ...draftWebhook,
                              response: { ...draftWebhook.response, body: e.target.value },
                            })
                          }
                          mono
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <Button
                  className="w-full h-9 text-xs"
                  disabled={savingWebhook}
                  onClick={handleWebhookSave}
                >
                  {savingWebhook ? "Saving..." : "Save configuration"}
                </Button>
              </div>
            )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionHeader({
  icon,
  title,
}: {
  icon: React.ReactNode;
  title: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted-foreground">{icon}</span>
      <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        {title}
      </p>
      <div className="flex-1 border-t border-border/30" />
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
    <div className="hairline rounded-[var(--radius-control)] bg-[var(--elev-2)]/40 p-3">
      <div className="mb-1 flex items-center gap-1.5 text-muted-foreground">
        {icon}
        <span className="text-[10px] uppercase tracking-wider">{label}</span>
      </div>
      <p className="mono text-[15px] font-semibold text-foreground leading-none">{value}</p>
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
    <div className="hairline flex items-center justify-between rounded-[var(--radius-control)] bg-[var(--elev-2)]/40 px-3 py-2.5">
      <div className="flex items-center gap-2.5">
        <span className="text-muted-foreground">{icon}</span>
        <span className="text-[12px] font-medium">{title}</span>
      </div>
      <div className="flex items-center gap-2">
        <code className="mono text-[11px] text-muted-foreground">{value}</code>
        <span
          className={cn(
            "h-1.5 w-1.5 rounded-full",
            isOnline ? "bg-[var(--status-ok)]" : "bg-[var(--status-warn)]"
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
  type?: "text" | "number" | "password";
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
