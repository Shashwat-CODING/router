import { useState } from 'react';
import {
  AudioChannelConfig,
  CameraMode,
  CameraPreset,
  DbClusterSummary,
  DbShardNodeState,
  HandTrackingStatus,
  RouterSummary,
  ServerNodeState,
  SimControlState,
} from '../types/router';
import { cn } from '../lib/utils';
import { AnimatedCounter } from './ui/animated-counter';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import {
  ChevronDownFill,
  ChevronUpFill,
  CloseFill,
  CrosshairFill,
  DropletsFill,
  FanFill,
  HandFill,
  HardDriveFill,
  LightbulbOffFill,
  LightbulbOnFill,
  MaximizeFill,
  MusicFill,
  OrbitFill,
  RadioFill,
  RefreshFill,
  RotateCcwFill,
  ServerFill,
  SlidersFill,
  SwitchboardFill,
  VolumeOffFill,
  VolumeOnFill,
  ZapFill,
} from './ui/filled-icons';
import { Kbd } from './ui/kbd';
import { ActivityFill } from './ui/filled-icons';
import { LiveMetricsPanel } from './LiveMetricsPanel';
import type {
  HouseLogEntry,
  KouzuMetricsSnapshot,
  KouzuMetricsStatus,
} from '../engine/data/KouzuMetrics';
import { Progress } from './ui/progress';
import { ScrollArea } from './ui/scroll-area';
import { Separator } from './ui/separator';
import { Switch } from './ui/switch';
import { Tabs, TabsList, TabsPanel, TabsTab } from './ui/tabs';
import { Toggle } from './ui/toggle';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Tooltip, TooltipPopup, TooltipTrigger } from './ui/tooltip';

type DockTab = 'live' | 'view' | 'nodes' | 'audio';

interface BottomControlDockProps {
  controls: SimControlState;
  nodes: ServerNodeState[];
  summary: RouterSummary;
  dbSummary?: DbClusterSummary;
  dbShards?: DbShardNodeState[];
  /** Real metrics snapshot from data.kouzu.in (null until the first one arrives). */
  liveMetrics?: KouzuMetricsSnapshot | null;
  houseLog?: HouseLogEntry[];
  metricsStatus?: KouzuMetricsStatus;
  selectedId: string | null;
  collapsed: boolean;
  handStatus: HandTrackingStatus;
  pointerLocked: boolean;
  showJoystick: boolean;
  onToggleCollapse: () => void;
  onToggleHandControl: () => void;
  onToggleRoomLights: () => void;
  onToggleFanRgb: () => void;
  onFocusSwitchboard: () => void;
  onResetView: () => void;
  onReconnect: () => void;
  onToggleAutoOrbit: () => void;
  onToggleSound: () => void;
  onToggleAudioChannel: (key: keyof AudioChannelConfig) => void;
  onSelectCameraMode: (mode: CameraMode) => void;
  onTogglePointerLock: () => void;
  onToggleJoystick: () => void;
  /** Opens the Main Office panel (cache / database / router desks). */
  onOpenOffice: () => void;
  onOpenHelp: () => void;
  onSelectCameraPreset: (preset: CameraPreset) => void;
  onSelectEntity: (id: string | null) => void;
  onFocusEntity: (id: string) => void;
  onOpenScreen: (id: string) => void;
}

const CAMERA_PRESETS: Array<{ id: CameraPreset; label: string; keyHint: string }> = [
  { id: 'orbital', label: 'Room', keyHint: '1' },
  { id: 'core', label: 'Server', keyHint: '2' },
  { id: 'tactical', label: 'Overview', keyHint: '3' },
  { id: 'low-angle', label: 'Roof', keyHint: '4' },
  { id: 'db-vault', label: 'DB Vault', keyHint: '5' },
  { id: 'main-office', label: 'Main Office', keyHint: '6' },
];

const AUDIO_CHANNELS = [
  {
    key: 'beeps',
    label: 'Buzzer',
    icon: RadioFill,
    activeTone: 'bg-sky-400/20 text-sky-200',
    iconActive: 'text-sky-400',
  },
  {
    key: 'fans',
    label: 'Fans',
    icon: FanFill,
    activeTone: 'bg-emerald-400/18 text-emerald-200',
    iconActive: 'text-emerald-400',
  },
  {
    key: 'pipes',
    label: 'Pipes',
    icon: DropletsFill,
    activeTone: 'bg-cyan-400/18 text-cyan-200',
    iconActive: 'text-cyan-400',
  },
  {
    key: 'sfx',
    label: 'Switches',
    icon: ZapFill,
    activeTone: 'bg-amber-400/18 text-amber-200',
    iconActive: 'text-amber-400',
  },
  {
    key: 'music',
    label: 'Ambient',
    icon: MusicFill,
    activeTone: 'bg-white/16 text-white',
    iconActive: 'text-white',
  },
] as const;

export function BottomControlDock({
  controls,
  nodes,
  summary,
  dbSummary,
  dbShards,
  liveMetrics,
  houseLog,
  metricsStatus,
  selectedId,
  collapsed,
  handStatus,
  pointerLocked,
  showJoystick,
  onToggleCollapse,
  onToggleHandControl,
  onToggleRoomLights,
  onToggleFanRgb,
  onFocusSwitchboard,
  onResetView,
  onReconnect,
  onToggleAutoOrbit,
  onToggleSound,
  onToggleAudioChannel,
  onSelectCameraMode,
  onTogglePointerLock,
  onToggleJoystick,
  onOpenOffice,
  onOpenHelp,
  onSelectCameraPreset,
  onSelectEntity,
  onFocusEntity,
  onOpenScreen,
}: BottomControlDockProps) {
  const [activeTab, setActiveTab] = useState<DockTab>('live');

  const isRouterSelected = selectedId === 'router';
  const isDbClusterSelected = selectedId === 'db-cluster';
  const isOfficeServerSelected = selectedId === 'office-main-server';
  const isOfficeCacheSelected = selectedId === 'office-cache-storage';
  const selectedDbShard =
    selectedId && selectedId.startsWith('db-exa-')
      ? dbShards?.find((s) => s.id === selectedId) ?? null
      : null;
  const selectedNode =
    selectedId &&
    !isRouterSelected &&
    !isDbClusterSelected &&
    !isOfficeServerSelected &&
    !isOfficeCacheSelected &&
    !selectedDbShard
      ? nodes.find((n) => n.id === selectedId) ?? null
      : null;
  const handActive = handStatus === 'active' || handStatus === 'initializing';
  const isDisconnected = summary.connectionStatus !== 'live';

  return (
    <div
      data-hand-ui="true"
      className={cn(
        'fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-20 max-w-[calc(100vw-1rem)] flex -translate-x-1/2 flex-col items-center pointer-events-none transition-[width] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
        handActive ? 'w-[min(660px,calc(92vw-228px))]' : 'w-[min(700px,92vw)]'
      )}
    >
      {/* Filled Dock Collapse / Expand Handle */}
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="secondary"
              size="xs"
              onClick={onToggleCollapse}
              aria-expanded={!collapsed}
              className="pointer-events-auto mb-1.5 h-6 rounded-md border border-white/12 bg-[#0c121e]/95 px-2.5 text-xs text-foreground/90 shadow-lg hover:bg-[#141d31]"
            />
          }
        >
          {collapsed ? (
            <>
              <ChevronUpFill className="size-3 text-sky-400" />
              <span>Controls</span>
            </>
          ) : (
            <>
              <ChevronDownFill className="size-3 text-sky-400" />
              <span>Hide</span>
            </>
          )}
        </TooltipTrigger>
        <TooltipPopup side="top">
          <span>{collapsed ? 'Show control board' : 'Hide control board'}</span>
          <Kbd>H</Kbd>
        </TooltipPopup>
      </Tooltip>

      {/* Main Dark Instrument Control Board (solid surface avoids WebGL compositor flicker) */}
      <div
        className={cn(
          'relative w-full overflow-hidden rounded-xl border border-white/12 bg-[#0c121e]/95 text-popover-foreground shadow-2xl transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-xl)-1px)] before:shadow-[inset_0_1px_rgba(255,255,255,0.08)]',
          collapsed
            ? 'pointer-events-none h-0 translate-y-[120%] border-0 opacity-0'
            : 'pointer-events-auto translate-y-0 opacity-100'
        )}
      >
        {/* Contextual Selected Server / DB / Main Office Monolith Bar */}
        {(selectedNode ||
          isRouterSelected ||
          isDbClusterSelected ||
          isOfficeServerSelected ||
          isOfficeCacheSelected ||
          selectedDbShard) && (
          <div className="flex items-center justify-between gap-2 border-b border-white/8 bg-white/[0.04] px-3 py-1.5">
            <div className="flex min-w-0 items-center gap-2.5 text-xs">
              {isDbClusterSelected || selectedDbShard || isOfficeCacheSelected ? (
                <HardDriveFill className="size-3.5 text-cyan-400" />
              ) : (
                <ServerFill className="size-3.5 text-sky-400" />
              )}
              <span className="truncate font-heading font-semibold text-foreground">
                {isRouterSelected
                  ? 'Swarm Main Router'
                  : isOfficeServerSelected
                    ? 'OMEGA-CORE · Main Office Server'
                    : isOfficeCacheSelected
                      ? 'L1 NVMe Cache Storage Array'
                      : isDbClusterSelected
                        ? 'Exascale DB Vault'
                        : selectedDbShard
                          ? `${selectedDbShard.code} · ${selectedDbShard.name}`
                          : `${selectedNode?.code} · ${selectedNode?.name}`}
              </span>
              <span className="truncate font-mono text-xs tabular-nums text-muted-foreground">
                {isRouterSelected ? (
                  <>
                    Load <AnimatedCounter value={summary.coreLoad} suffix="%" /> ·{' '}
                    <AnimatedCounter value={summary.requests1m} suffix="/1m" /> · Q:
                    <AnimatedCounter value={summary.totalInQueue} />
                  </>
                ) : isOfficeServerSelected ? (
                  'Swarm Uplink · L1 Cache Bus · DB Vault Trunk'
                ) : isOfficeCacheSelected ? (
                  '64-Slot Fast Read-Through · Direct Main Server Bus'
                ) : isDbClusterSelected && dbSummary ? (
                  <>
                    <AnimatedCounter value={dbSummary.qps} suffix=" QPS" /> · P99{' '}
                    <AnimatedCounter value={dbSummary.p99LatencyMs} decimals={1} suffix="ms" /> ·{' '}
                    <AnimatedCounter value={dbSummary.coolantTempC} decimals={1} suffix="°C" />
                  </>
                ) : selectedDbShard ? (
                  <>
                    CPU <AnimatedCounter value={Math.round(selectedDbShard.cpuLoad)} suffix="%" /> ·{' '}
                    <AnimatedCounter value={selectedDbShard.iops} suffix=" IOPS" /> ·{' '}
                    <AnimatedCounter value={selectedDbShard.tempC} decimals={1} suffix="°C" />
                  </>
                ) : selectedNode ? (
                  <>
                    {selectedNode.online ? (
                      <AnimatedCounter value={Math.round(selectedNode.load)} suffix="%" />
                    ) : (
                      'DOWN'
                    )}{' '}
                    · Q:
                    <AnimatedCounter value={selectedNode.inQueue} /> ·{' '}
                    <AnimatedCounter value={selectedNode.idSharePct} decimals={1} suffix="%" />
                  </>
                ) : (
                  ''
                )}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {isOfficeServerSelected || isOfficeCacheSelected ? (
                <Button variant="info" size="xs" onClick={onOpenOffice}>
                  <MaximizeFill className="size-3" />
                  <span>Main Office</span>
                </Button>
              ) : (
                <Button
                  variant="info"
                  size="xs"
                  onClick={() =>
                    onOpenScreen(
                      isRouterSelected
                        ? 'router'
                        : isDbClusterSelected
                          ? 'db-cluster'
                          : selectedDbShard
                            ? selectedDbShard.id
                            : selectedNode!.id
                    )
                  }
                >
                  <MaximizeFill className="size-3" />
                  <span>Full Screen</span>
                </Button>
              )}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="secondary"
                      size="icon-xs"
                      onClick={() => onSelectEntity(null)}
                      aria-label="Clear selection"
                    />
                  }
                >
                  <CloseFill className="size-3" />
                </TooltipTrigger>
                <TooltipPopup side="top">
                  <span>Clear selection</span>
                  <Kbd>ESC</Kbd>
                </TooltipPopup>
              </Tooltip>
            </div>
          </div>
        )}

        <Tabs
          value={activeTab}
          onValueChange={(next) => {
            if (next === 'live' || next === 'view' || next === 'nodes' || next === 'audio') {
              setActiveTab(next);
            }
          }}
        >
          {/* Single-Row Header: Animated Filled coss Tabs + Solid Quick Controls */}
          <div className="flex items-center justify-between gap-2 border-b border-white/8 px-2.5 py-1.5">
            <TabsList aria-label="Control sections">
              <TabsTab value="live">
                <ActivityFill className="size-3" />
                <span>Live</span>
              </TabsTab>
              <TabsTab value="view">
                <SlidersFill className="size-3" />
                <span>View</span>
              </TabsTab>
              <TabsTab value="nodes">
                <ServerFill className="size-3" />
                <span className="tabular-nums">
                  Nodes ({summary.onlineNodes}/{summary.totalNodes})
                </span>
              </TabsTab>
              <TabsTab value="audio">
                <VolumeOnFill className="size-3" />
                <span>Audio</span>
              </TabsTab>
            </TabsList>

            {/* Solid Filled Quick Action Toolbar */}
            <div className="flex shrink-0 items-center gap-1.5">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={onToggleFanRgb}
                      aria-label="Toggle Fan RGB lighting"
                      aria-pressed={controls.fanRgbOn}
                      className={cn(
                        controls.fanRgbOn &&
                          'text-foreground shadow-[inset_0_-2px_0_var(--focus)]'
                      )}
                    />
                  }
                >
                  <FanFill
                    className={cn(
                      'size-3',
                      controls.fanRgbOn && 'motion-safe:animate-[spin_3s_linear_infinite]'
                    )}
                  />
                  {/* Small RGB swatch: shows the lighting state without a rainbow fill. */}
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex h-2 w-4 overflow-hidden rounded-sm border border-border-strong',
                      !controls.fanRgbOn && 'opacity-40'
                    )}
                  >
                    <span className="h-full flex-1 bg-accent-cache" />
                    <span className="h-full flex-1 bg-accent-db" />
                    <span className="h-full flex-1 bg-status-warn" />
                  </span>
                  <span>{controls.fanRgbOn ? 'Fan RGB On' : 'Fan RGB Off'}</span>
                </TooltipTrigger>
                <TooltipPopup side="top">
                  <span>
                    {controls.fanRgbOn ? 'Turn off fan RGB lights' : 'Turn on fan RGB lights'}
                  </span>
                  <Kbd>G</Kbd>
                </TooltipPopup>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant={controls.roomLightsOn ? 'warning' : 'secondary'}
                      size="xs"
                      onClick={onToggleRoomLights}
                      aria-pressed={controls.roomLightsOn}
                    />
                  }
                >
                  {controls.roomLightsOn ? (
                    <LightbulbOnFill className="size-3" />
                  ) : (
                    <LightbulbOffFill className="size-3" />
                  )}
                  <span>Lights</span>
                </TooltipTrigger>
                <TooltipPopup side="top">
                  <span>Toggle room lights</span>
                  <Kbd>L</Kbd>
                </TooltipPopup>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant={handActive ? 'info' : 'secondary'}
                      size="xs"
                      onClick={onToggleHandControl}
                      aria-pressed={handActive}
                    />
                  }
                >
                  <HandFill className="size-3" />
                  <span>
                    {handStatus === 'initializing'
                      ? 'Cam...'
                      : handStatus === 'active'
                        ? 'Hands On'
                        : 'Hands'}
                  </span>
                </TooltipTrigger>
                <TooltipPopup side="top">
                  <span>Toggle webcam hand gestures</span>
                </TooltipPopup>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant={controls.soundEnabled ? 'success' : 'secondary'}
                      size="icon-xs"
                      onClick={onToggleSound}
                      aria-label="Toggle room audio"
                      aria-pressed={controls.soundEnabled}
                    />
                  }
                >
                  {controls.soundEnabled ? (
                    <VolumeOnFill className="size-3.5" />
                  ) : (
                    <VolumeOffFill className="size-3.5" />
                  )}
                </TooltipTrigger>
                <TooltipPopup side="top">
                  <span>{controls.soundEnabled ? 'Mute room audio' : 'Enable room audio'}</span>
                </TooltipPopup>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={onResetView}
                    />
                  }
                >
                  <RotateCcwFill className="size-3" />
                  <span>Reset</span>
                </TooltipTrigger>
                <TooltipPopup side="top">
                  <span>Reset camera &amp; view</span>
                  <Kbd>R</Kbd>
                </TooltipPopup>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={onOpenOffice}
                      aria-label="Open Main Office: cache, database and router desks"
                    />
                  }
                >
                  <span>Main Office</span>
                </TooltipTrigger>
                <TooltipPopup side="top">
                  <span>Cache, records vault &amp; router desks</span>
                  <Kbd>O</Kbd>
                </TooltipPopup>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="secondary"
                      size="icon-xs"
                      onClick={onOpenHelp}
                      aria-label="Show PC and Mobile controls"
                    />
                  }
                >
                  <span className="font-mono text-xs font-semibold leading-none">?</span>
                </TooltipTrigger>
                <TooltipPopup side="top">
                  <span>PC &amp; Mobile controls</span>
                  <Kbd>?</Kbd>
                </TooltipPopup>
              </Tooltip>
            </div>
          </div>

          {/* Tab 1: View & Camera Presets */}
          <TabsPanel value="view" className="px-3 py-2.5">
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <ToggleGroup
                    multiple={false}
                    value={[controls.cameraPreset]}
                    onValueChange={(vals) => {
                      const next = vals[0] as CameraPreset | undefined;
                      if (next) onSelectCameraPreset(next);
                    }}
                    aria-label="Camera presets"
                  >
                    {CAMERA_PRESETS.map((cam) => (
                      <Tooltip key={cam.id}>
                        <TooltipTrigger
                          render={<ToggleGroupItem value={cam.id} size="xs" />}
                        >
                          {cam.label}
                        </TooltipTrigger>
                        <TooltipPopup side="top">
                          <span>{cam.label} camera</span>
                          <Kbd>{cam.keyHint}</Kbd>
                        </TooltipPopup>
                      </Tooltip>
                    ))}
                  </ToggleGroup>

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={onFocusSwitchboard}
                        />
                      }
                    >
                      <SwitchboardFill className="size-3 text-amber-400" />
                      <span>Switchboard</span>
                    </TooltipTrigger>
                    <TooltipPopup side="top">
                      <span>Focus wall light switchboard</span>
                    </TooltipPopup>
                  </Tooltip>
                </div>

                <div className="flex items-center gap-1.5">
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant={controls.cameraMode === 'fpp' ? 'info' : 'secondary'}
                          size="xs"
                          onClick={() =>
                            onSelectCameraMode(controls.cameraMode === 'fpp' ? 'orbit' : 'fpp')
                          }
                          aria-pressed={controls.cameraMode === 'fpp'}
                        />
                      }
                    >
                      {controls.cameraMode === 'fpp' ? (
                        <CrosshairFill className="size-3" />
                      ) : (
                        <OrbitFill className="size-3" />
                      )}
                      <span>{controls.cameraMode === 'fpp' ? 'FPP Walk' : 'Orbit'}</span>
                    </TooltipTrigger>
                    <TooltipPopup side="top">
                      <span>
                        {controls.cameraMode === 'fpp'
                          ? 'First-person walk (WASD, Shift, C, Space) · click for Orbit'
                          : 'Switch to First-Person Player mode'}
                      </span>
                      <Kbd>V</Kbd>
                    </TooltipPopup>
                  </Tooltip>

                  {controls.cameraMode === 'fpp' ? (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            variant={pointerLocked ? 'success' : 'secondary'}
                            size="xs"
                            onClick={onTogglePointerLock}
                            aria-pressed={pointerLocked}
                          />
                        }
                      >
                        <CrosshairFill className="size-3" />
                        <span>{pointerLocked ? 'Locked' : 'Mouse Look'}</span>
                      </TooltipTrigger>
                      <TooltipPopup side="top">
                        <span>Lock mouse for 360° FPS look (ESC to unlock)</span>
                        <Kbd>F</Kbd>
                      </TooltipPopup>
                    </Tooltip>
                  ) : (
                    <Toggle
                      variant="outline"
                      size="xs"
                      pressed={controls.autoOrbit}
                      onPressedChange={() => onToggleAutoOrbit()}
                      aria-label="Toggle auto orbit"
                    >
                      <OrbitFill className="size-3" />
                      <span>Auto: {controls.autoOrbit ? 'On' : 'Off'}</span>
                    </Toggle>
                  )}

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant={showJoystick ? 'info' : 'secondary'}
                          size="xs"
                          onClick={onToggleJoystick}
                          aria-pressed={showJoystick}
                        />
                      }
                    >
                      <svg viewBox="0 0 24 24" fill="currentColor" className="size-3" aria-hidden="true">
                        <path d="M12 2.5a3.5 3.5 0 1 1-1.15 6.81v3.72c3.82.22 6.9 1.66 6.9 3.97 0 2.48-3.47 4.5-7.75 4.5S2.25 19.48 2.25 17c0-2.31 3.08-3.75 6.9-3.97V9.31A3.5 3.5 0 0 1 12 2.5Zm0 12.6c-3.15 0-5.65 1.05-5.65 1.9 0 .85 2.5 1.9 5.65 1.9s5.65-1.05 5.65-1.9c0-.85-2.5-1.9-5.65-1.9Z" />
                      </svg>
                      <span>Joystick</span>
                    </TooltipTrigger>
                    <TooltipPopup side="top">
                      <span>{showJoystick ? 'Hide touch joystick' : 'Show touch joystick'}</span>
                      <Kbd>J</Kbd>
                    </TooltipPopup>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => onOpenScreen('router')}
                        />
                      }
                    >
                      <MaximizeFill className="size-3 text-sky-400" />
                      <span>Screen</span>
                    </TooltipTrigger>
                    <TooltipPopup side="top">
                      <span>Open Main Router console</span>
                    </TooltipPopup>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => onOpenScreen('db-cluster')}
                        />
                      }
                    >
                      <HardDriveFill className="size-3 text-cyan-400" />
                      <span>DB Console</span>
                    </TooltipTrigger>
                    <TooltipPopup side="top">
                      <span>Open Exascale DB Vault &amp; Real-DB Adapter</span>
                    </TooltipPopup>
                  </Tooltip>
                </div>
              </div>

              <Separator />

              {/* Clean Tabular Swarm Telemetry Readout */}
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-muted-foreground">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    <span className="mr-1.5 text-muted-foreground/75">REQ/1M</span>
                    <AnimatedCounter
                      value={summary.requests1m}
                      className="font-semibold text-foreground"
                    />
                  </span>
                  <span>
                    <span className="mr-1.5 text-muted-foreground/75">TOTAL</span>
                    <AnimatedCounter
                      value={summary.requestsTotal}
                      className="text-foreground/90"
                    />
                  </span>
                  <span>
                    <span className="mr-1.5 text-muted-foreground/75">QUEUE</span>
                    <AnimatedCounter
                      value={summary.totalInQueue}
                      className="font-semibold text-warning-foreground"
                    />
                  </span>
                  <span>
                    <span className="mr-1.5 text-muted-foreground/75">LOAD</span>
                    <AnimatedCounter
                      value={summary.coreLoad}
                      suffix="%"
                      className={cn(
                        'font-semibold',
                        summary.spikeActive || summary.coreLoad >= 82
                          ? 'text-destructive-foreground'
                          : summary.coreLoad >= 58
                            ? 'text-warning-foreground'
                            : 'text-success-foreground'
                      )}
                    />
                  </span>
                  {summary.spikeActive && (
                    <Badge variant="error" size="sm" className="font-mono">
                      <ZapFill className="size-2.5" />
                      <span>SPIKE</span>
                    </Badge>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {isDisconnected ? (
                    <Button
                      variant="warning"
                      size="xs"
                      onClick={onReconnect}
                      className="h-5 px-2 font-mono text-xs"
                    >
                      <RefreshFill className="size-2.5" />
                      <span>Reconnect</span>
                    </Button>
                  ) : (
                    <span className="text-xs text-success-foreground/90">
                      LIVE · swarm.kouzu.in
                    </span>
                  )}
                </div>
              </div>
            </div>
          </TabsPanel>

          {/* Tab 0: Real data.kouzu.in metrics + house log */}
          <TabsPanel value="live" className="px-3 py-2.5">
            <LiveMetricsPanel
              metrics={liveMetrics ?? null}
              log={houseLog ?? []}
              status={metricsStatus ?? 'connecting'}
            />
          </TabsPanel>

          {/* Tab 2: Live Cluster Nodes */}
          <TabsPanel value="nodes" className="px-3 py-2.5">
            <ScrollArea className="max-h-36">
              {nodes.length === 0 ? (
                <div className="py-5 text-center font-mono text-xs text-muted-foreground">
                  Syncing live Swarm instances...
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1.5 pr-1 sm:grid-cols-5">
                  {nodes.map((node) => {
                    const isSelected = selectedId === node.id;
                    const loadPct = node.online ? Math.round(node.load) : 0;
                    const indicatorCls = !node.online
                      ? 'bg-muted-foreground/40'
                      : node.paused
                        ? 'bg-amber-400'
                        : node.status === 'overloaded'
                          ? 'bg-rose-500'
                          : node.status === 'elevated'
                            ? 'bg-amber-400'
                            : 'bg-emerald-400';

                    return (
                      <div
                        key={node.id}
                        className={cn(
                          'flex flex-col gap-1.5 rounded-lg px-2.5 py-2 transition-colors duration-150',
                          isSelected
                            ? 'bg-sky-400/20 ring-1 ring-sky-400/50'
                            : 'bg-white/[0.07] hover:bg-white/[0.11]'
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => onFocusEntity(node.id)}
                            className="cursor-pointer truncate text-left font-mono text-xs font-semibold text-foreground outline-none transition-colors hover:text-sky-300 focus-visible:underline"
                          >
                            {node.code}
                          </button>
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <Button
                                  variant="secondary"
                                  size="icon-xs"
                                  onClick={() => onOpenScreen(node.id)}
                                  aria-label={`Open ${node.code} full-screen`}
                                  className="size-5 bg-white/10 text-foreground/80 hover:bg-sky-400 hover:text-slate-950"
                                />
                              }
                            >
                              <MaximizeFill className="size-2.5" />
                            </TooltipTrigger>
                            <TooltipPopup side="top">
                              <span>Open {node.code} monitor</span>
                            </TooltipPopup>
                          </Tooltip>
                        </div>

                        <Progress
                          value={loadPct}
                          aria-label={`${node.code} load`}
                          trackClassName="h-1 bg-white/12"
                          indicatorClassName={indicatorCls}
                        />

                        <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                          <span
                            className={cn(
                              !node.online
                                ? 'text-destructive-foreground'
                                : node.paused
                                  ? 'text-warning-foreground'
                                  : 'text-success-foreground'
                            )}
                          >
                            {!node.online ? (
                              'DOWN'
                            ) : node.paused ? (
                              'PAUSE'
                            ) : (
                              <AnimatedCounter value={loadPct} suffix="%" />
                            )}
                          </span>
                          <span className="text-muted-foreground">
                            Q:<AnimatedCounter value={node.inQueue} />
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </ScrollArea>
          </TabsPanel>

          {/* Tab 3: Room Audio Mixer */}
          <TabsPanel value="audio" className="px-3 py-2.5">
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
              {AUDIO_CHANNELS.map(({ key, label, icon: Icon, activeTone, iconActive }) => {
                const isOn = controls.audioChannels[key] && controls.soundEnabled;
                return (
                  <label
                    key={key}
                    className={cn(
                      'flex cursor-pointer items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 transition-colors duration-150',
                      isOn
                        ? activeTone
                        : 'bg-white/[0.07] text-muted-foreground hover:bg-white/[0.11] hover:text-foreground'
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Icon
                        className={cn('size-3.5 shrink-0', isOn ? iconActive : 'opacity-70')}
                      />
                      <span className="truncate text-xs font-semibold">{label}</span>
                    </span>
                    <Switch
                      size="sm"
                      checked={isOn}
                      onCheckedChange={() => onToggleAudioChannel(key)}
                      aria-label={`Toggle ${label} audio`}
                    />
                  </label>
                );
              })}
            </div>
          </TabsPanel>
        </Tabs>
      </div>
    </div>
  );
}
