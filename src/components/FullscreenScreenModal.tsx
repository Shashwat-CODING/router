import { useEffect, useRef, useState } from 'react';
import { DB_SAMPLE_JSON_SCHEMA } from '../engine/DbTelemetryEngine';
import {
  DbAdapterConfig,
  DbAdapterMode,
  DbClusterSummary,
  DbQueryLogEntry,
  DbShardNodeState,
  RequestLogEntry,
  RouterSummary,
  ServerNodeState,
} from '../types/router';
import { cn } from '../lib/utils';
import { Alert, AlertDescription, AlertTitle } from './ui/alert';
import { AnimatedCounter } from './ui/animated-counter';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import {
  Dialog,
  DialogClose,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from './ui/dialog';
import {
  ActivityFill,
  AlertFill,
  CloseFill,
  CpuFill,
  CrosshairFill,
  HardDriveFill,
  LayersFill,
  NetworkFill,
  ServerFill,
  SlidersFill,
  ThermometerFill,
  WifiOffFill,
  WifiOnFill,
} from './ui/filled-icons';
import { Kbd } from './ui/kbd';
import { LiveWaveformChart } from './ui/live-waveform-chart';
import { Progress } from './ui/progress';
import { ScrollArea } from './ui/scroll-area';
import { Tabs, TabsList, TabsPanel, TabsTab } from './ui/tabs';
import { Tooltip, TooltipPopup, TooltipTrigger } from './ui/tooltip';

interface FullscreenScreenModalProps {
  screenId: string | null;
  summary: RouterSummary;
  nodes: ServerNodeState[];
  logs: RequestLogEntry[];
  dbSummary: DbClusterSummary;
  dbShards: DbShardNodeState[];
  dbQueries: DbQueryLogEntry[];
  dbConfig: DbAdapterConfig;
  onConfigureDbAdapter: (cfg: DbAdapterConfig) => void;
  onSelectScreen: (id: string) => void;
  onFocus3D: (id: string) => void;
  onReconnect: () => void;
  onClose: () => void;
}

type ConsoleTab = 'overview' | 'events' | 'adapter';
type TonalMood = 'healthy' | 'elevated' | 'critical' | 'syncing';

interface TonalTheme {
  badgeClass: string;
  canvasBg: string;
  headerBg: string;
  switcherBg: string;
  cardBg: string;
  elevatedBg: string;
  itemBg: string;
  accentCardBg: string;
  accentText: string;
  iconAccent: string;
  activeBtn: string;
  chartBg: string;
  stroke: string;
  secondaryStroke: string;
  barTrack: string;
  barFill: string;
}

const TONAL_THEMES: Record<TonalMood, TonalTheme> = {
  healthy: {
    badgeClass: 'bg-emerald-400/90 text-slate-950',
    canvasBg: 'bg-[#12151c]',
    headerBg: 'bg-[#181c26]',
    switcherBg: 'bg-[#151922]',
    cardBg: 'bg-[#1b202b]',
    elevatedBg: 'bg-[#232938]',
    itemBg: 'bg-[#222836] hover:bg-[#2a3142]',
    accentCardBg: 'bg-[#1b2638]',
    accentText: 'text-sky-300',
    iconAccent: 'bg-sky-400/18 text-sky-300',
    activeBtn: 'bg-sky-400 text-slate-950 hover:bg-sky-300',
    chartBg: 'bg-[#141821]',
    stroke: '#38bdf8',
    secondaryStroke: '#fbbf24',
    barTrack: 'bg-black/30',
    barFill: 'bg-sky-400',
  },
  elevated: {
    badgeClass: 'bg-amber-400 text-slate-950',
    canvasBg: 'bg-[#151412]',
    headerBg: 'bg-[#1d1b18]',
    switcherBg: 'bg-[#191714]',
    cardBg: 'bg-[#201e1a]',
    elevatedBg: 'bg-[#2a2621]',
    itemBg: 'bg-[#292520] hover:bg-[#332e27]',
    accentCardBg: 'bg-[#2b2419]',
    accentText: 'text-amber-300',
    iconAccent: 'bg-amber-400/18 text-amber-300',
    activeBtn: 'bg-amber-400 text-slate-950 hover:bg-amber-300',
    chartBg: 'bg-[#171512]',
    stroke: '#fbbf24',
    secondaryStroke: '#38bdf8',
    barTrack: 'bg-black/30',
    barFill: 'bg-amber-400',
  },
  critical: {
    badgeClass: 'bg-rose-500 text-white',
    canvasBg: 'bg-[#161215]',
    headerBg: 'bg-[#1f191d]',
    switcherBg: 'bg-[#1a1519]',
    cardBg: 'bg-[#221c20]',
    elevatedBg: 'bg-[#2d242a]',
    itemBg: 'bg-[#2b2228] hover:bg-[#362b32]',
    accentCardBg: 'bg-[#301c23]',
    accentText: 'text-rose-300',
    iconAccent: 'bg-rose-500/20 text-rose-300',
    activeBtn: 'bg-rose-500 text-white hover:bg-rose-400',
    chartBg: 'bg-[#181316]',
    stroke: '#fb7185',
    secondaryStroke: '#fbbf24',
    barTrack: 'bg-black/30',
    barFill: 'bg-rose-400',
  },
  syncing: {
    badgeClass: 'bg-sky-400 text-slate-950',
    canvasBg: 'bg-[#12151c]',
    headerBg: 'bg-[#181c26]',
    switcherBg: 'bg-[#151922]',
    cardBg: 'bg-[#1b202b]',
    elevatedBg: 'bg-[#232938]',
    itemBg: 'bg-[#222836] hover:bg-[#2a3142]',
    accentCardBg: 'bg-[#1b2638]',
    accentText: 'text-sky-300',
    iconAccent: 'bg-sky-400/18 text-sky-300',
    activeBtn: 'bg-sky-400 text-slate-950 hover:bg-sky-300',
    chartBg: 'bg-[#141821]',
    stroke: '#38bdf8',
    secondaryStroke: '#fbbf24',
    barTrack: 'bg-black/30',
    barFill: 'bg-sky-400',
  },
};

export function FullscreenScreenModal({
  screenId,
  summary,
  nodes,
  logs,
  dbSummary,
  dbShards,
  dbQueries,
  dbConfig,
  onConfigureDbAdapter,
  onSelectScreen,
  onFocus3D,
  onReconnect,
  onClose,
}: FullscreenScreenModalProps) {
  const open = Boolean(screenId);
  const lastScreenIdRef = useRef<string>('router');
  if (screenId) {
    lastScreenIdRef.current = screenId;
  }
  const activeScreenId = screenId ?? lastScreenIdRef.current;
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('overview');

  const [draftMode, setDraftMode] = useState<DbAdapterMode>(dbConfig.mode);
  const [draftUrl, setDraftUrl] = useState<string>(dbConfig.endpointUrl);
  const [draftPollMs, setDraftPollMs] = useState<number>(dbConfig.pollIntervalMs);
  const [copiedSchema, setCopiedSchema] = useState(false);

  useEffect(() => {
    setDraftMode(dbConfig.mode);
    setDraftUrl(dbConfig.endpointUrl);
    setDraftPollMs(dbConfig.pollIntervalMs);
  }, [dbConfig.mode, dbConfig.endpointUrl, dbConfig.pollIntervalMs]);

  const isMain = activeScreenId === 'router';
  const isDbCluster = activeScreenId === 'db-cluster';
  const activeDbShard = activeScreenId.startsWith('db-exa-')
    ? dbShards.find((s) => s.id === activeScreenId) ?? null
    : null;
  const isDbScreen = isDbCluster || Boolean(activeDbShard);
  const activeNode =
    !isMain && !isDbScreen ? nodes.find((n) => n.id === activeScreenId) ?? null : null;

  const effectiveTab: ConsoleTab = !isDbScreen && consoleTab === 'adapter' ? 'overview' : consoleTab;

  const nodeLoad = activeNode && activeNode.online ? Math.round(activeNode.load) : 0;
  const nodeTempNum = activeNode
    ? activeNode.online
      ? 31 + nodeLoad * 0.45
      : 22.4
    : 0;
  const nodeFanRpm = activeNode
    ? activeNode.online
      ? Math.round(1420 + nodeLoad * 28)
      : 0
    : 0;

  const filteredLogs = isMain
    ? logs.slice(0, 24)
    : logs.filter((l) => l.routes[activeScreenId] !== undefined).slice(0, 24);

  const filteredQueries = isDbCluster
    ? dbQueries.slice(0, 28)
    : activeDbShard
      ? dbQueries.filter((q) => q.targetShard === activeDbShard.code).slice(0, 28)
      : [];

  const mood: TonalMood = isDbCluster
    ? dbSummary.connectionStatus === 'error'
      ? 'critical'
      : dbSummary.clusterLoad > 78
        ? 'elevated'
        : dbSummary.connectionStatus === 'connecting'
          ? 'syncing'
          : 'healthy'
    : activeDbShard
      ? activeDbShard.status === 'degraded'
        ? 'critical'
        : activeDbShard.status === 'busy'
          ? 'elevated'
          : activeDbShard.status === 'syncing'
            ? 'syncing'
            : 'healthy'
      : isMain
        ? summary.connectionStatus === 'error' || summary.spikeActive
          ? 'critical'
          : summary.coreLoad > 74
            ? 'elevated'
            : summary.connectionStatus === 'live'
              ? 'healthy'
              : 'syncing'
        : !activeNode || !activeNode.online || activeNode.status === 'overloaded'
          ? 'critical'
          : activeNode.paused || activeNode.status === 'elevated'
            ? 'elevated'
            : 'healthy';

  const statusLabel = isDbCluster
    ? dbSummary.connectionStatus === 'live'
      ? 'REAL DB LIVE'
      : dbSummary.connectionStatus === 'connecting'
        ? 'CONNECTING'
        : dbSummary.connectionStatus === 'error'
          ? 'FALLBACK SIM'
          : 'SIM MODE'
    : activeDbShard
      ? activeDbShard.status.toUpperCase()
      : isMain
        ? summary.connectionStatus === 'error'
          ? 'OFFLINE'
          : summary.spikeActive
            ? 'SPIKE'
            : summary.coreLoad > 74
              ? 'HIGH LOAD'
              : summary.connectionStatus === 'live'
                ? 'LIVE'
                : 'SYNCING'
        : !activeNode || !activeNode.online
          ? 'DOWN'
          : activeNode.paused
            ? 'PAUSED'
            : activeNode.status === 'overloaded'
              ? 'OVERLOADED'
              : activeNode.status === 'elevated'
                ? 'ELEVATED'
                : 'ONLINE';

  const theme = TONAL_THEMES[mood];

  const handleApplyAdapter = () => {
    onConfigureDbAdapter({
      mode: draftMode,
      endpointUrl: draftUrl.trim(),
      pollIntervalMs: Number.isFinite(draftPollMs) ? Math.max(400, draftPollMs) : 1500,
    });
  };

  const handleResetToSim = () => {
    setDraftMode('sim');
    onConfigureDbAdapter({
      mode: 'sim',
      endpointUrl: draftUrl.trim(),
      pollIntervalMs: Number.isFinite(draftPollMs) ? Math.max(400, draftPollMs) : 1500,
    });
  };

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard.writeText(DB_SAMPLE_JSON_SCHEMA);
      setCopiedSchema(true);
      window.setTimeout(() => setCopiedSchema(false), 1800);
    } catch {
      // Clipboard blocked in restricted iframe context
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogPopup
        fullscreen
        data-hand-ui="true"
        className={cn(
          'border-0-none transition-colors duration-300',
          theme.canvasBg
        )}
        aria-label={
          isDbCluster
            ? 'Exascale DB Vault Console'
            : activeDbShard
              ? `${activeDbShard.code} Console`
              : isMain
                ? 'Swarm Main Router Console'
                : `${activeNode?.code ?? activeScreenId} Console`
        }
      >
        {/* Full-Width Borderless Header */}
        <DialogHeader
          className={cn(
            'border-0 px-4 py-3-none transition-colors duration-300 sm:px-6',
            theme.headerBg
          )}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className={cn('rounded-lg p-2 transition-colors', theme.iconAccent)}>
              {isDbScreen ? (
                <HardDriveFill className="size-4" />
              ) : (
                <ServerFill className="size-4" />
              )}
            </div>
            <div className="flex min-w-0 items-center gap-2.5">
              <DialogTitle className="truncate text-base font-semibold tracking-tight text-white sm:text-lg">
                {isDbCluster
                  ? 'Kouzu Exascale DB Vault'
                  : activeDbShard
                    ? `${activeDbShard.code} · ${activeDbShard.name}`
                    : isMain
                      ? 'Swarm Core Router'
                      : `${activeNode?.code ?? activeScreenId} · ${activeNode?.name ?? 'Node'}`}
              </DialogTitle>
              <Badge
                className={cn(
                  'rounded-md border-0 px-2 font-mono text-xs font-semibold',
                  theme.badgeClass
                )}
              >
                {statusLabel}
              </Badge>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isDbScreen ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setConsoleTab('adapter')}
                className={cn(
                  'border-0 font-semibold text-white',
                  effectiveTab === 'adapter'
                    ? theme.activeBtn
                    : cn(theme.elevatedBg, 'hover:bg-white/15')
                )}
              >
                <SlidersFill className="size-3.5" />
                <span>Connect Real DB</span>
              </Button>
            ) : (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="secondary"
                      size="icon-sm"
                      onClick={onReconnect}
                      aria-label="Reconnect live feed"
                      className={cn(
                        'border-0',
                        summary.connectionStatus === 'live'
                          ? theme.elevatedBg
                          : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                      )}
                    />
                  }
                >
                  {summary.connectionStatus === 'live' ? (
                    <WifiOnFill className="size-3.5 text-emerald-400" />
                  ) : (
                    <WifiOffFill className="size-3.5" />
                  )}
                </TooltipTrigger>
                <TooltipPopup side="bottom">
                  <span>
                    {summary.connectionStatus === 'live'
                      ? 'Connected · Click to reconnect'
                      : 'Disconnected · Click to reconnect'}
                  </span>
                </TooltipPopup>
              </Tooltip>
            )}

            <Button
              size="sm"
              onClick={() => {
                onFocus3D(activeScreenId);
                onClose();
              }}
              className={cn('border-0 font-semibold', theme.activeBtn)}
            >
              <CrosshairFill className="size-3.5" />
              <span>Focus 3D</span>
            </Button>

            <DialogClose
              render={
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label="Close full-screen monitor"
                  className={cn('border-0 text-white/90 hover:text-white', theme.elevatedBg)}
                />
              }
            >
              <CloseFill className="size-3.5" />
              <span>Close</span>
              <Kbd>ESC</Kbd>
            </DialogClose>
          </div>
        </DialogHeader>

        {/* Full-Width Combined Server / DB Switcher & View Tabs Toolbar */}
        <Tabs
          value={effectiveTab}
          onValueChange={(next) => {
            if (next === 'overview' || next === 'events' || next === 'adapter') {
              setConsoleTab(next);
            }
          }}
          className="min-h-0 flex-1"
        >
          <div
            className={cn(
              'flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-2 transition-colors duration-300 sm:px-6',
              theme.switcherBg
            )}
          >
            <nav aria-label="Switch active hardware screen" className="min-w-0 flex-1">
              <ScrollArea orientation="horizontal">
                <div className="flex items-center gap-1.5 py-0.5">
                  <Button
                    size="xs"
                    onClick={() => onSelectScreen('router')}
                    className={cn(
                      'border-0 font-mono text-xs tabular-nums',
                      isMain
                        ? 'bg-white text-slate-950 hover:bg-white/90'
                        : cn(theme.elevatedBg, 'text-white/75 hover:text-white')
                    )}
                  >
                    Core Router
                  </Button>
                  {nodes.map((node) => {
                    const isCurrent = activeScreenId === node.id;
                    return (
                      <Button
                        key={node.id}
                        size="xs"
                        onClick={() => onSelectScreen(node.id)}
                        className={cn(
                          'border-0 font-mono text-xs tabular-nums',
                          isCurrent
                            ? 'bg-white text-slate-950 hover:bg-white/90'
                            : !node.online
                              ? 'bg-white/[0.04] text-muted-foreground hover:bg-white/10 hover:text-white/75'
                              : cn(theme.elevatedBg, 'text-white/80 hover:text-white')
                        )}
                      >
                        {node.code}
                      </Button>
                    );
                  })}

                  <span className="mx-1 h-4 w-px shrink-0 bg-white/15" aria-hidden="true" />

                  <Button
                    size="xs"
                    onClick={() => onSelectScreen('db-cluster')}
                    className={cn(
                      'border-0 font-mono text-xs tabular-nums',
                      isDbCluster
                        ? 'bg-cyan-300 text-slate-950 hover:bg-cyan-200'
                        : cn(theme.elevatedBg, 'text-cyan-200/85 hover:text-white')
                    )}
                  >
                    DB Vault
                  </Button>
                  {dbShards.map((shard) => {
                    const isCurrent = activeScreenId === shard.id;
                    return (
                      <Button
                        key={shard.id}
                        size="xs"
                        onClick={() => onSelectScreen(shard.id)}
                        className={cn(
                          'border-0 font-mono text-xs tabular-nums',
                          isCurrent
                            ? 'bg-cyan-300 text-slate-950 hover:bg-cyan-200'
                            : cn(theme.elevatedBg, 'text-cyan-100/75 hover:text-white')
                        )}
                      >
                        {shard.code}
                      </Button>
                    );
                  })}
                </div>
              </ScrollArea>
            </nav>

            <TabsList aria-label="Console view" className={cn('shrink-0 p-1', theme.cardBg)}>
              <TabsTab value="overview" className="h-7 px-3 text-xs">
                <ActivityFill className="size-3.5" />
                <span>Overview</span>
              </TabsTab>
              <TabsTab value="events" className="h-7 px-3 text-xs">
                <LayersFill className="size-3.5" />
                <span className="tabular-nums">
                  {isDbScreen
                    ? `Query Stream (${filteredQueries.length})`
                    : `Activity Log (${filteredLogs.length})`}
                </span>
              </TabsTab>
              {isDbScreen && (
                <TabsTab value="adapter" className="h-7 px-3 text-xs">
                  <SlidersFill className="size-3.5" />
                  <span>Connect DB</span>
                </TabsTab>
              )}
            </TabsList>
          </div>

          {/* Full-Bleed Full-Height Workspace Body */}
          <DialogPanel className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-6 lg:overflow-hidden">
            {!isMain && !isDbScreen && !activeNode ? (
              <Alert
                variant="warning"
                className="rounded-xl border-0 bg-[#2b2419] p-4 text-amber-200"
              >
                <AlertFill />
                <div>
                  <AlertTitle className="font-semibold text-white">Node Offline</AlertTitle>
                  <AlertDescription className="font-mono text-amber-200/85">
                    {activeScreenId} is not active in the current cluster snapshot.
                  </AlertDescription>
                </div>
              </Alert>
            ) : (
              <>
                {/* 4 Full-Width Balanced KPI Cards */}
                <section className="grid shrink-0 grid-cols-2 gap-3.5 lg:grid-cols-4">
                  <div
                    className={cn(
                      'flex flex-col justify-between gap-2 rounded-2xl px-4 py-3.5 transition-colors duration-300',
                      theme.accentCardBg
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className={cn('text-xs font-medium', theme.accentText)}>
                        {isDbCluster
                          ? 'Cluster QPS'
                          : activeDbShard
                            ? 'Shard CPU Load'
                            : isMain
                              ? 'Cluster Load'
                              : 'Node Load'}
                      </span>
                      <span className={cn('rounded-lg p-1.5', theme.iconAccent)}>
                        <CpuFill className="size-3.5" />
                      </span>
                    </div>
                    <div className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-white">
                      {isDbCluster ? (
                        <AnimatedCounter value={dbSummary.qps} />
                      ) : activeDbShard ? (
                        <AnimatedCounter value={Math.round(activeDbShard.cpuLoad)} suffix="%" />
                      ) : (
                        <AnimatedCounter value={isMain ? summary.coreLoad : nodeLoad} suffix="%" />
                      )}
                    </div>
                    <Progress
                      value={
                        isDbCluster
                          ? Math.min(100, dbSummary.clusterLoad)
                          : activeDbShard
                            ? Math.min(100, Math.round(activeDbShard.cpuLoad))
                            : isMain
                              ? Math.min(100, summary.coreLoad)
                              : nodeLoad
                      }
                      aria-label="Load percentage"
                      trackClassName={cn('h-1.5', theme.barTrack)}
                      indicatorClassName={theme.barFill}
                    />
                  </div>

                  <div
                    className={cn(
                      'flex flex-col justify-between gap-1.5 rounded-2xl px-4 py-3.5 transition-colors duration-300',
                      theme.cardBg
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">
                        {isDbCluster
                          ? 'P99 Latency'
                          : activeDbShard
                            ? 'NVMe IOPS'
                            : isMain
                              ? 'Traffic / min'
                              : 'Active Queue'}
                      </span>
                      <span className="rounded-lg bg-emerald-400/15 p-1.5 text-emerald-300">
                        {isMain || isDbScreen ? (
                          <NetworkFill className="size-3.5" />
                        ) : (
                          <LayersFill className="size-3.5" />
                        )}
                      </span>
                    </div>
                    <div className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-white">
                      {isDbCluster ? (
                        <AnimatedCounter
                          value={dbSummary.p99LatencyMs}
                          decimals={1}
                          suffix=" ms"
                        />
                      ) : activeDbShard ? (
                        <AnimatedCounter value={activeDbShard.iops} />
                      ) : (
                        <AnimatedCounter
                          value={isMain ? summary.requests1m : activeNode!.inQueue}
                        />
                      )}
                    </div>
                    <div className="font-mono text-xs tabular-nums text-muted-foreground">
                      {isDbCluster ? (
                        `${dbSummary.readsPerSec} R / ${dbSummary.writesPerSec} W/s`
                      ) : activeDbShard ? (
                        <AnimatedCounter
                          value={activeDbShard.activeQueries}
                          suffix=" active queries"
                        />
                      ) : isMain ? (
                        <AnimatedCounter value={summary.liveRps} decimals={1} suffix=" req/s live" />
                      ) : (
                        <AnimatedCounter
                          value={activeNode!.workItems1m}
                          suffix=" work units / 1m"
                        />
                      )}
                    </div>
                  </div>

                  <div
                    className={cn(
                      'flex flex-col justify-between gap-1.5 rounded-2xl px-4 py-3.5 transition-colors duration-300',
                      theme.cardBg
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">
                        {isDbCluster
                          ? 'Cache Hit Ratio'
                          : activeDbShard
                            ? 'Blade Temp'
                            : isMain
                              ? 'Active Nodes'
                              : 'Temperature'}
                      </span>
                      <span className="rounded-lg bg-amber-400/15 p-1.5 text-amber-300">
                        {isMain ? (
                          <ServerFill className="size-3.5" />
                        ) : (
                          <ThermometerFill className="size-3.5" />
                        )}
                      </span>
                    </div>
                    <div className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-white">
                      {isDbCluster ? (
                        <AnimatedCounter value={dbSummary.cacheHitPct} decimals={1} suffix="%" />
                      ) : activeDbShard ? (
                        <AnimatedCounter value={activeDbShard.tempC} decimals={1} suffix="°C" />
                      ) : isMain ? (
                        <>
                          <AnimatedCounter value={summary.onlineNodes} />
                          <span className="text-muted-foreground">/</span>
                          <AnimatedCounter value={summary.totalNodes} />
                        </>
                      ) : (
                        <AnimatedCounter value={nodeTempNum} decimals={1} suffix="°C" />
                      )}
                    </div>
                    <div className="font-mono text-xs tabular-nums text-muted-foreground">
                      {isDbCluster ? (
                        <AnimatedCounter
                          value={dbSummary.coolantTempC}
                          decimals={1}
                          suffix="°C CDU coolant"
                        />
                      ) : activeDbShard ? (
                        `Role: ${activeDbShard.role}`
                      ) : isMain ? (
                        <AnimatedCounter value={summary.takingWorkNodes} suffix=" accepting work" />
                      ) : (
                        <AnimatedCounter value={nodeFanRpm} suffix=" RPM fan speed" />
                      )}
                    </div>
                  </div>

                  <div
                    className={cn(
                      'flex flex-col justify-between gap-1.5 rounded-2xl px-4 py-3.5 transition-colors duration-300',
                      theme.cardBg
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">
                        {isDbCluster
                          ? 'Active Connections'
                          : activeDbShard
                            ? 'Storage Used'
                            : isMain
                              ? 'Queue Depth'
                              : 'Traffic Share'}
                      </span>
                      <span className="rounded-lg bg-sky-400/15 p-1.5 text-sky-300">
                        <ActivityFill className="size-3.5" />
                      </span>
                    </div>
                    <div className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-white">
                      {isDbCluster ? (
                        <AnimatedCounter value={dbSummary.activeConnections} />
                      ) : activeDbShard ? (
                        <AnimatedCounter value={activeDbShard.storagePct} decimals={1} suffix="%" />
                      ) : isMain ? (
                        <AnimatedCounter value={summary.totalInQueue} />
                      ) : (
                        <AnimatedCounter
                          value={activeNode!.idSharePct}
                          decimals={1}
                          suffix="%"
                        />
                      )}
                    </div>
                    <div className="font-mono text-xs tabular-nums text-muted-foreground">
                      {isDbCluster ? (
                        `${dbSummary.storageUsedTb} / ${dbSummary.storageTotalTb} TB`
                      ) : activeDbShard ? (
                        <AnimatedCounter
                          value={activeDbShard.replicationLagMs}
                          decimals={1}
                          suffix=" ms rep lag"
                        />
                      ) : isMain ? (
                        <AnimatedCounter value={summary.requestsTotal} suffix=" total routed" />
                      ) : (
                        <AnimatedCounter value={activeNode!.totalHandled} suffix=" total handled" />
                      )}
                    </div>
                  </div>
                </section>

                {/* Tab 1: Full-Height Overview Bento */}
                <TabsPanel
                  value="overview"
                  className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12"
                >
                  <div
                    className={cn(
                      'flex min-h-[300px] flex-col gap-3 rounded-2xl p-4 transition-colors duration-300 lg:col-span-8 lg:min-h-0 xl:col-span-9',
                      theme.cardBg
                    )}
                  >
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white/85">
                        {isDbCluster
                          ? 'Exascale Cluster Load & QPS Waveform'
                          : activeDbShard
                            ? `${activeDbShard.code} CPU Load & Active Queries`
                            : `Real-Time Load & ${isMain ? 'Throughput' : 'Queue Depth'}`}
                      </span>
                      <div className="flex items-center gap-3.5 font-mono text-xs text-muted-foreground">
                        <span className={theme.accentText}>■ Load %</span>
                        <span className="text-amber-300">
                          ■{' '}
                          {isDbCluster
                            ? 'QPS'
                            : activeDbShard
                              ? 'Queries'
                              : isMain
                                ? 'Req/1m'
                                : 'Queue'}
                        </span>
                        <span className="text-muted-foreground">60fps</span>
                      </div>
                    </div>
                    <LiveWaveformChart
                      streamKey={activeScreenId}
                      primaryValue={
                        isDbCluster
                          ? dbSummary.clusterLoad
                          : activeDbShard
                            ? activeDbShard.cpuLoad
                            : isMain
                              ? summary.coreLoad
                              : nodeLoad
                      }
                      primaryMax={100}
                      primaryColor={theme.stroke}
                      primaryLabel="Load %"
                      secondaryValue={
                        isDbCluster
                          ? dbSummary.qps
                          : activeDbShard
                            ? activeDbShard.activeQueries
                            : isMain
                              ? summary.requests1m
                              : activeNode && activeNode.online
                                ? activeNode.inQueue
                                : 0
                      }
                      secondaryMinMax={
                        isDbCluster ? 9000 : activeDbShard ? 85 : isMain ? 120 : 25
                      }
                      secondaryColor={theme.secondaryStroke}
                      secondaryLabel={
                        isDbCluster
                          ? 'QPS'
                          : activeDbShard
                            ? 'Queries'
                            : isMain
                              ? 'Req/1m'
                              : 'Queue'
                      }
                      className={cn('h-full min-h-[240px] flex-1 rounded-xl', theme.chartBg)}
                    />
                  </div>

                  <div
                    className={cn(
                      'flex min-h-[280px] flex-col gap-3 rounded-2xl p-4 transition-colors duration-300 lg:col-span-4 lg:min-h-0 xl:col-span-3',
                      theme.cardBg
                    )}
                  >
                    {isDbCluster ? (
                      <>
                        <div className="flex shrink-0 items-center justify-between">
                          <span className="text-xs font-semibold text-white/85">
                            Exascale Monoliths
                          </span>
                          <span className="font-mono text-xs tabular-nums text-muted-foreground">
                            {dbShards.length} racks
                          </span>
                        </div>
                        <ScrollArea className="min-h-0 flex-1">
                          <div className="flex flex-col gap-1.5 pr-1">
                            {dbShards.map((shard) => {
                              const pct = Math.round(shard.cpuLoad);
                              const barCls =
                                shard.status === 'degraded'
                                  ? 'bg-rose-400'
                                  : shard.status === 'busy'
                                    ? 'bg-amber-400'
                                    : shard.status === 'syncing'
                                      ? 'bg-sky-400'
                                      : 'bg-emerald-400';

                              return (
                                <button
                                  key={shard.id}
                                  type="button"
                                  onClick={() => onSelectScreen(shard.id)}
                                  className={cn(
                                    'flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors duration-150',
                                    theme.itemBg
                                  )}
                                >
                                  <div className="min-w-0">
                                    <div className="font-mono text-xs font-semibold text-white">
                                      {shard.code}
                                    </div>
                                    <div className="font-mono text-xs text-muted-foreground">
                                      {shard.role}
                                    </div>
                                  </div>
                                  <Progress
                                    value={pct}
                                    aria-label={`${shard.code} load`}
                                    className="flex-1"
                                    trackClassName="h-1.5 bg-black/30"
                                    indicatorClassName={barCls}
                                  />
                                  <span className="w-10 text-right font-mono text-xs font-semibold tabular-nums text-white/90">
                                    <AnimatedCounter value={pct} suffix="%" />
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </ScrollArea>
                      </>
                    ) : activeDbShard ? (
                      <>
                        <div className="flex shrink-0 items-center justify-between">
                          <span className="text-xs font-semibold text-white/85">
                            Monolith Telemetry
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {activeDbShard.code}
                          </span>
                        </div>
                        <dl className="flex shrink-0 flex-col gap-2 font-mono text-xs">
                          <div
                            className={cn(
                              'flex items-center justify-between rounded-xl px-3.5 py-2.5',
                              theme.elevatedBg
                            )}
                          >
                            <dt className="text-muted-foreground">Role</dt>
                            <dd className="font-semibold text-cyan-300">{activeDbShard.role}</dd>
                          </div>
                          <div
                            className={cn(
                              'flex items-center justify-between rounded-xl px-3.5 py-2.5',
                              theme.elevatedBg
                            )}
                          >
                            <dt className="text-muted-foreground">NVMe IOPS</dt>
                            <dd className="tabular-nums text-white">
                              <AnimatedCounter value={activeDbShard.iops} />
                            </dd>
                          </div>
                          <div
                            className={cn(
                              'flex items-center justify-between rounded-xl px-3.5 py-2.5',
                              theme.elevatedBg
                            )}
                          >
                            <dt className="text-muted-foreground">Active Queries</dt>
                            <dd className="tabular-nums text-white">
                              <AnimatedCounter value={activeDbShard.activeQueries} />
                            </dd>
                          </div>
                          <div
                            className={cn(
                              'flex items-center justify-between rounded-xl px-3.5 py-2.5',
                              theme.elevatedBg
                            )}
                          >
                            <dt className="text-muted-foreground">Rep Lag</dt>
                            <dd className="tabular-nums text-white">
                              <AnimatedCounter
                                value={activeDbShard.replicationLagMs}
                                decimals={1}
                                suffix=" ms"
                              />
                            </dd>
                          </div>
                        </dl>

                        <div className="mt-1 flex min-h-0 flex-1 flex-col gap-2">
                          <span className="text-xs font-semibold text-white/75">
                            Recent Shard Queries
                          </span>
                          <ScrollArea className="min-h-0 flex-1">
                            <div className="flex flex-col gap-1.5 pr-1 font-mono text-xs">
                              {filteredQueries.length === 0 ? (
                                <div className="py-4 text-center text-muted-foreground">
                                  No recent queries
                                </div>
                              ) : (
                                filteredQueries.slice(0, 8).map((q) => (
                                  <div
                                    key={q.id}
                                    className={cn(
                                      'flex items-center justify-between rounded-lg px-3 py-1.5',
                                      theme.elevatedBg
                                    )}
                                  >
                                    <span className="font-semibold text-cyan-300">{q.op}</span>
                                    <span className="text-white/80">{q.durationMs}ms</span>
                                    <span
                                      className={cn(
                                        'font-semibold',
                                        q.ok ? 'text-emerald-400' : 'text-rose-400'
                                      )}
                                    >
                                      {q.ok ? 'OK' : 'ERR'}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>
                          </ScrollArea>
                        </div>
                      </>
                    ) : isMain ? (
                      <>
                        <div className="flex shrink-0 items-center justify-between">
                          <span className="text-xs font-semibold text-white/85">Cluster Nodes</span>
                          <span className="font-mono text-xs tabular-nums text-muted-foreground">
                            <AnimatedCounter value={summary.onlineNodes} />/
                            <AnimatedCounter value={summary.totalNodes} /> up
                          </span>
                        </div>
                        <ScrollArea className="min-h-0 flex-1">
                          <div className="flex flex-col gap-1.5 pr-1">
                            {nodes.length === 0 ? (
                              <div className="py-8 text-center font-mono text-xs text-muted-foreground">
                                Syncing nodes...
                              </div>
                            ) : (
                              nodes.map((node) => {
                                const pct = node.online ? Math.round(node.load) : 0;
                                const barCls = !node.online
                                  ? 'bg-white/25'
                                  : node.paused || node.status === 'elevated'
                                    ? 'bg-amber-400'
                                    : node.status === 'overloaded'
                                      ? 'bg-rose-400'
                                      : 'bg-emerald-400';

                                return (
                                  <button
                                    key={node.id}
                                    type="button"
                                    onClick={() => onSelectScreen(node.id)}
                                    className={cn(
                                      'flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors duration-150',
                                      theme.itemBg
                                    )}
                                  >
                                    <span className="font-mono text-xs font-semibold text-white">
                                      {node.code}
                                    </span>
                                    <Progress
                                      value={pct}
                                      aria-label={`${node.code} load`}
                                      className="flex-1"
                                      trackClassName="h-1.5 bg-black/30"
                                      indicatorClassName={barCls}
                                    />
                                    <span
                                      className={cn(
                                        'w-10 text-right font-mono text-xs font-semibold tabular-nums',
                                        !node.online
                                          ? 'text-rose-400'
                                          : node.paused
                                            ? 'text-amber-300'
                                            : 'text-white/90'
                                      )}
                                    >
                                      {!node.online ? (
                                        'DOWN'
                                      ) : (
                                        <AnimatedCounter value={pct} suffix="%" />
                                      )}
                                    </span>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </ScrollArea>
                      </>
                    ) : (
                      <>
                        <div className="flex shrink-0 items-center justify-between">
                          <span className="text-xs font-semibold text-white/85">Node Status</span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {activeNode!.code}
                          </span>
                        </div>
                        <dl className="flex shrink-0 flex-col gap-2 font-mono text-xs">
                          <div
                            className={cn(
                              'flex items-center justify-between rounded-xl px-3.5 py-2.5',
                              theme.elevatedBg
                            )}
                          >
                            <dt className="text-muted-foreground">Health</dt>
                            <dd
                              className={cn(
                                'font-semibold',
                                activeNode!.online ? 'text-emerald-400' : 'text-rose-400'
                              )}
                            >
                              {activeNode!.health.toUpperCase()}
                            </dd>
                          </div>
                          <div
                            className={cn(
                              'flex items-center justify-between rounded-xl px-3.5 py-2.5',
                              theme.elevatedBg
                            )}
                          >
                            <dt className="text-muted-foreground">Accepting Work</dt>
                            <dd className="font-semibold text-white">
                              {activeNode!.takesNewWork ? 'YES' : 'NO'}
                            </dd>
                          </div>
                          <div
                            className={cn(
                              'flex items-center justify-between rounded-xl px-3.5 py-2.5',
                              theme.elevatedBg
                            )}
                          >
                            <dt className="text-muted-foreground">Handled</dt>
                            <dd className="tabular-nums text-white">
                              <AnimatedCounter value={activeNode!.totalHandled} />
                            </dd>
                          </div>
                          <div
                            className={cn(
                              'flex items-center justify-between rounded-xl px-3.5 py-2.5',
                              theme.elevatedBg
                            )}
                          >
                            <dt className="text-muted-foreground">Errors</dt>
                            <dd
                              className={cn(
                                'tabular-nums font-semibold',
                                activeNode!.errorCount > 0 ? 'text-rose-400' : 'text-muted-foreground'
                              )}
                            >
                              <AnimatedCounter value={activeNode!.errorCount} />
                            </dd>
                          </div>
                        </dl>

                        <div className="mt-1 flex min-h-0 flex-1 flex-col gap-2">
                          <span className="text-xs font-semibold text-white/75">
                            Recent Hits
                          </span>
                          <ScrollArea className="min-h-0 flex-1">
                            <div className="flex flex-col gap-1.5 pr-1 font-mono text-xs">
                              {filteredLogs.length === 0 ? (
                                <div className="py-4 text-center text-muted-foreground">
                                  No recent hits
                                </div>
                              ) : (
                                filteredLogs.slice(0, 8).map((log) => (
                                  <div
                                    key={log.id}
                                    className={cn(
                                      'flex items-center justify-between rounded-lg px-3 py-1.5',
                                      theme.elevatedBg
                                    )}
                                  >
                                    <span className="text-muted-foreground">{log.timestamp}</span>
                                    <span className="text-white/90">
                                      ×{log.routes[activeScreenId] ?? 0}
                                    </span>
                                    <span
                                      className={cn(
                                        'font-semibold',
                                        log.statusCode >= 500
                                          ? 'text-rose-400'
                                          : log.statusCode >= 400
                                            ? 'text-amber-300'
                                            : 'text-emerald-400'
                                      )}
                                    >
                                      {log.statusCode}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>
                          </ScrollArea>
                        </div>
                      </>
                    )}
                  </div>
                </TabsPanel>

                {/* Tab 2: Activity Feed / DB Query Stream */}
                <TabsPanel value="events" className="flex min-h-0 flex-1 flex-col">
                  <div
                    className={cn(
                      'flex min-h-0 flex-1 flex-col gap-3 overflow-hidden rounded-2xl p-4 transition-colors duration-300',
                      theme.cardBg
                    )}
                  >
                    <div className="flex shrink-0 items-center justify-between">
                      <span className="text-xs font-semibold text-white/85">
                        {isDbScreen ? 'Live Database Query Stream' : 'Recent Activity'}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {isDbScreen
                          ? `${filteredQueries.length} queries`
                          : `${filteredLogs.length} events`}
                      </span>
                    </div>

                    <ScrollArea className="min-h-0 flex-1">
                      {isDbScreen ? (
                        filteredQueries.length === 0 ? (
                          <div className="py-12 text-center text-sm text-muted-foreground">
                            Waiting for database query events...
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 gap-2 pr-1 xl:grid-cols-2">
                            {filteredQueries.map((q) => (
                              <div
                                key={q.id}
                                className={cn(
                                  'flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5',
                                  theme.itemBg
                                )}
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <Badge
                                    size="sm"
                                    className={cn(
                                      'w-16 justify-center rounded-md border-0 font-mono text-xs font-semibold',
                                      !q.ok
                                        ? 'bg-rose-500 text-white'
                                        : q.op === 'INSERT' || q.op === 'UPDATE'
                                          ? 'bg-amber-400 text-slate-950'
                                          : 'bg-cyan-400/90 text-slate-950'
                                    )}
                                  >
                                    {q.op}
                                  </Badge>
                                  <span className="truncate font-mono text-xs font-normal text-white/90">
                                    {q.targetShard} · {q.rowsAffected} rows · {q.durationMs}ms
                                  </span>
                                </div>
                                <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                                  {q.timestamp}
                                </span>
                              </div>
                            ))}
                          </div>
                        )
                      ) : filteredLogs.length === 0 ? (
                        <div className="py-12 text-center text-sm text-muted-foreground">
                          Waiting for live activity...
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-2 pr-1 xl:grid-cols-2">
                          {filteredLogs.map((log) => {
                            const routeEntries = Object.entries(log.routes);
                            const totalReqs = isMain
                              ? routeEntries.reduce((sum, [, count]) => sum + count, 0)
                              : log.routes[activeScreenId] ?? 0;

                            const primaryTargetId = routeEntries[0]?.[0] ?? null;
                            const targetSummary =
                              routeEntries.length === 0
                                ? 'Core Router'
                                : routeEntries.length <= 2
                                  ? routeEntries.map(([id]) => id.toUpperCase()).join(', ')
                                  : `${routeEntries
                                      .slice(0, 2)
                                      .map(([id]) => id.toUpperCase())
                                      .join(', ')} +${routeEntries.length - 2}`;

                            const isError = log.statusCode >= 500;
                            const isWarn = !isError && log.statusCode >= 400;
                            const statusText = isError ? 'ERR' : isWarn ? 'WARN' : 'OK';
                            const statusCls = isError
                              ? 'bg-rose-500 text-white'
                              : isWarn
                                ? 'bg-amber-400 text-slate-950'
                                : 'bg-emerald-400/90 text-slate-950';

                            const summaryLine = isMain
                              ? `Routed ${totalReqs || 1} req${totalReqs === 1 ? '' : 's'} → ${targetSummary}`
                              : `Handled ${totalReqs || 1} request${totalReqs === 1 ? '' : 's'}`;

                            return (
                              <button
                                key={log.id}
                                type="button"
                                onClick={() => {
                                  if (isMain && primaryTargetId) {
                                    onSelectScreen(primaryTargetId);
                                  }
                                }}
                                className={cn(
                                  'flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors duration-150',
                                  theme.itemBg,
                                  isMain && primaryTargetId ? 'cursor-pointer' : 'cursor-default'
                                )}
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <Badge
                                    size="sm"
                                    className={cn(
                                      'w-12 justify-center rounded-md border-0 font-mono text-xs font-semibold',
                                      statusCls
                                    )}
                                  >
                                    {statusText}
                                  </Badge>
                                  <span className="truncate text-xs font-medium text-white/90">
                                    {summaryLine}
                                  </span>
                                  {log.front && (
                                    <Badge
                                      size="sm"
                                      className="rounded-md border-0 bg-amber-400/20 font-mono text-xs font-semibold text-amber-300"
                                    >
                                      Priority
                                    </Badge>
                                  )}
                                </div>
                                <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                                  {log.timestamp}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </ScrollArea>
                  </div>
                </TabsPanel>

                {/* Tab 3: Ready-to-Wire Real Database Adapter */}
                {isDbScreen && (
                  <TabsPanel value="adapter" className="flex min-h-0 flex-1 flex-col">
                    <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
                      <div
                        className={cn(
                          'flex flex-col gap-4 rounded-2xl p-4 lg:col-span-6',
                          theme.cardBg
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-white">
                            External Database Telemetry Adapter
                          </span>
                          <Badge
                            size="sm"
                            className={cn('border-0 font-mono text-xs', theme.badgeClass)}
                          >
                            {statusLabel}
                          </Badge>
                        </div>

                        <p className="text-xs leading-relaxed text-muted-foreground">
                          Point the Exascale DB Vault at a real WebSocket stream or REST JSON
                          endpoint to drive all 6 supercomputer rack LCDs, fiber pulses, and
                          workstation screens from live metrics. Automatic simulation takes over
                          safely whenever disconnected.
                        </p>

                        <div className="flex flex-col gap-2">
                          <span className="text-xs font-medium text-white/80">Adapter Mode</span>
                          <div className="grid grid-cols-3 gap-2">
                            {(
                              [
                                { id: 'sim', label: 'Live Sim' },
                                { id: 'websocket', label: 'WebSocket' },
                                { id: 'rest', label: 'REST Poll' },
                              ] as const
                            ).map((opt) => (
                              <Button
                                key={opt.id}
                                size="sm"
                                variant="secondary"
                                onClick={() => setDraftMode(opt.id)}
                                className={cn(
                                  'border-0 font-mono text-xs',
                                  draftMode === opt.id
                                    ? theme.activeBtn
                                    : cn(theme.elevatedBg, 'text-white/80 hover:text-white')
                                )}
                              >
                                {opt.label}
                              </Button>
                            ))}
                          </div>
                        </div>

                        {draftMode !== 'sim' && (
                          <div className="flex flex-col gap-3">
                            <label className="flex flex-col gap-1.5">
                              <span className="text-xs font-medium text-white/80">
                                {draftMode === 'websocket'
                                  ? 'WebSocket URL (ws:// or wss://)'
                                  : 'REST Endpoint URL (http:// or https://)'}
                              </span>
                              <input
                                type="url"
                                value={draftUrl}
                                onChange={(e) => setDraftUrl(e.target.value)}
                                placeholder={
                                  draftMode === 'websocket'
                                    ? 'ws://localhost:8080/db-telemetry'
                                    : 'http://localhost:8080/api/db-stats'
                                }
                                className={cn(
                                  'h-9 rounded-lg border border-white/10 px-3 font-mono text-xs text-white outline-none focus:border-sky-400',
                                  theme.elevatedBg
                                )}
                              />
                            </label>

                            {draftMode === 'rest' && (
                              <label className="flex flex-col gap-1.5">
                                <span className="text-xs font-medium text-white/80">
                                  Poll Interval (ms, min 400)
                                </span>
                                <input
                                  type="number"
                                  min={400}
                                  step={100}
                                  value={draftPollMs}
                                  onChange={(e) =>
                                    setDraftPollMs(Number(e.target.value) || 1500)
                                  }
                                  className={cn(
                                    'h-9 w-40 rounded-lg border border-white/10 px-3 font-mono text-xs text-white outline-none focus:border-sky-400',
                                    theme.elevatedBg
                                  )}
                                />
                              </label>
                            )}
                          </div>
                        )}

                        {dbSummary.lastError && (
                          <Alert
                            variant="warning"
                            className="rounded-xl border-0 bg-[#2b2419] p-3 text-amber-200"
                          >
                            <AlertFill />
                            <div>
                              <AlertTitle className="text-xs font-semibold text-white">
                                Using Local Simulation Fallback
                              </AlertTitle>
                              <AlertDescription className="font-mono text-xs text-amber-200/85">
                                {dbSummary.lastError}
                              </AlertDescription>
                            </div>
                          </Alert>
                        )}

                        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                          <Button
                            size="sm"
                            onClick={handleApplyAdapter}
                            className={cn('border-0 font-semibold', theme.activeBtn)}
                          >
                            {draftMode === 'sim' ? 'Activate Sim Mode' : 'Apply & Connect'}
                          </Button>
                          {dbConfig.mode !== 'sim' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={handleResetToSim}
                              className={cn('border-0 text-white/85', theme.elevatedBg)}
                            >
                              Switch to Sim
                            </Button>
                          )}
                        </div>
                      </div>

                      <div
                        className={cn(
                          'flex min-h-0 flex-col gap-3 rounded-2xl p-4 lg:col-span-6',
                          theme.cardBg
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-white">
                            Expected JSON Payload Schema
                          </span>
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={handleCopySchema}
                            className={cn('border-0 font-mono text-xs', theme.elevatedBg)}
                          >
                            {copiedSchema ? 'Copied!' : 'Copy JSON'}
                          </Button>
                        </div>

                        <p className="text-xs text-muted-foreground">
                          Push this JSON over WebSocket or return it from your REST GET route. Any
                          omitted fields smoothly preserve simulated defaults.
                        </p>

                        <ScrollArea className="min-h-0 flex-1 rounded-xl bg-[#0e1117] p-3">
                          <pre className="font-mono text-xs leading-relaxed text-cyan-200">
                            {DB_SAMPLE_JSON_SCHEMA}
                          </pre>
                        </ScrollArea>
                      </div>
                    </div>
                  </TabsPanel>
                )}
              </>
            )}
          </DialogPanel>
        </Tabs>
      </DialogPopup>
    </Dialog>
  );
}
