import { useCallback, useEffect, useRef, useState } from 'react';
import { BottomControlDock } from './components/BottomControlDock';
import { ControlsHelpModal } from './components/ControlsHelpModal';
import { FullscreenScreenModal } from './components/FullscreenScreenModal';
import { HandControlOverlay } from './components/HandControlOverlay';
import { MobileJoystickOverlay } from './components/MobileJoystickOverlay';
import { NodeLabelsOverlay } from './components/NodeLabelsOverlay';
import { Alert, AlertDescription, AlertTitle } from './components/ui/alert';
import { Button } from './components/ui/button';
import { Card } from './components/ui/card';
import { AlertFill, RefreshFill } from './components/ui/filled-icons';
import { TooltipProvider } from './components/ui/tooltip';
import { MainOfficePanel } from './components/MainOfficePanel';
import { CacheLayer } from './engine/data/CacheLayer';
import { DatabaseLayer } from './engine/data/DatabaseLayer';
import { MainOffice, OfficeSnapshot } from './engine/data/MainOffice';
import { DummyRecordsDataSource } from './engine/data/RecordsDataSource';
import {
  KOUZU_METRICS_BASE_URL,
  KouzuMetricsClient,
  buildHouseLogEntry,
  HOUSE_LOG_MAX,
  type HouseLogEntry,
  type KouzuMetricsSnapshot,
  type KouzuMetricsStatus,
  metricsToCacheStats,
  metricsToDatabaseStats,
  metricsToDbPayload,
} from './engine/data/KouzuMetrics';
import { DbTelemetryEngine } from './engine/DbTelemetryEngine';
import { HandGestureController } from './engine/HandGestureController';
import { RouterSimulation } from './engine/RouterSimulation';
import { SoundEngine } from './engine/SoundEngine';
import { RouterSceneController } from './scene/RouterSceneController';
import {
  AudioChannelConfig,
  CameraMode,
  CameraPreset,
  DbAdapterConfig,
  DbClusterSummary,
  DbQueryLogEntry,
  DbShardNodeState,
  HandTrackingFrame,
  HandTrackingStatus,
  ProjectedLabel,
  RequestLogEntry,
  OfficeRecord,
  RouterSummary,
  ServerNodeState,
  SimControlState,
} from './types/router';

/**
 * Builds the Main Office: the floor that coordinates the screens, the cache layer and the
 * database layer. The records come from DummyRecordsDataSource today; swapping in
 * HttpRecordsDataSource(baseUrl) here is the only change needed when the endpoint exists.
 */
function createMainOffice(): MainOffice {
  const cache = new CacheLayer<OfficeRecord>({ capacity: 24, ttlMs: 45_000 });
  const db = new DatabaseLayer({ source: new DummyRecordsDataSource(), latencyMs: 180 });
  return new MainOffice({ cache, db });
}

const EMPTY_HAND_FRAME: HandTrackingFrame = {
  detected: false,
  handCount: 0,
  gesture: 'none',
  cursorX: 0.5,
  cursorY: 0.5,
  pinchStrength: 0,
  pinchJustClicked: false,
  pinchDoubleClicked: false,
  pinchTapPending: false,
  deltaX: 0,
  deltaY: 0,
  zoomDelta: 0,
  heightDelta: 0,
  twoHandSpread: 0,
  hands: [],
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const simRef = useRef<RouterSimulation | null>(null);
  const dbRef = useRef<DbTelemetryEngine | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);
  const sceneRef = useRef<RouterSceneController | null>(null);
  const handCtrlRef = useRef<HandGestureController | null>(null);
  const officeRef = useRef<MainOffice | null>(null);

  // Engines are created lazily and recreated by the main effect when a remount nulled
  // them out, so a StrictMode double-invoke (or any future remount) never leaves the app
  // holding disposed engines with a dead WebSocket.
  if (!simRef.current) {
    simRef.current = new RouterSimulation();
  }
  if (!dbRef.current) {
    dbRef.current = new DbTelemetryEngine();
  }
  if (!soundRef.current) {
    soundRef.current = new SoundEngine();
  }
  if (!officeRef.current) {
    officeRef.current = createMainOffice();
  }

  const [controls, setControls] = useState<SimControlState>({
    paused: false,
    autoOrbit: false,
    showLabels: false, // Live 3D telemetry LCD screens are mounted directly on every server
    soundEnabled: false,
    roomLightsOn: true, // Balanced room lighting ON by default; toggleable via 3D Wall Switchboard or L key
    fanRgbOn: true, // Animated RGB lighting on all server, ceiling & PC fans; toggleable via Dock or G key
    audioChannels: {
      fans: true,
      pipes: true,
      beeps: true,
      sfx: true,
      music: false,
    },
    cameraPreset: 'orbital',
    cameraMode: 'fpp',
  });

  const [nodes, setNodes] = useState<ServerNodeState[]>(() =>
    simRef.current!.nodes.map((n) => ({ ...n }))
  );
  const [logs, setLogs] = useState<RequestLogEntry[]>(() => [...simRef.current!.logs]);
  const [summary, setSummary] = useState<RouterSummary>(() => simRef.current!.getSummary());
  const [dbSummary, setDbSummary] = useState<DbClusterSummary>(() => dbRef.current!.getSummary());
  const [dbShards, setDbShards] = useState<DbShardNodeState[]>(() =>
    dbRef.current!.shards.map((s) => ({ ...s }))
  );
  const [dbQueries, setDbQueries] = useState<DbQueryLogEntry[]>(() => [...dbRef.current!.queries]);
  const [dbConfig, setDbConfig] = useState<DbAdapterConfig>(() => dbRef.current!.getConfig());
  const [officeSnapshot, setOfficeSnapshot] = useState<OfficeSnapshot>(() =>
    officeRef.current!.getSnapshot()
  );
  const [officeRecords, setOfficeRecords] = useState<OfficeRecord[]>([]);
  const [liveMetrics, setLiveMetricsState] = useState<KouzuMetricsSnapshot | null>(null);
  const [houseLog, setHouseLog] = useState<HouseLogEntry[]>([]);
  const [metricsStatus, setMetricsStatus] = useState<KouzuMetricsStatus>('connecting');
  // Deep link: ?office=1 opens the Main Office straight away (handy for sharing the console).
  const [officeOpen, setOfficeOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('office') === '1';
  });
  const officeOpenRef = useRef(false);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [fullscreenScreenId, setFullscreenScreenId] = useState<string | null>(null);
  const fullscreenScreenRef = useRef<string | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [webglError, setWebglError] = useState(false);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [showJoystick, setShowJoystick] = useState(() => {
    if (typeof window === 'undefined') return false;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    return coarse || navigator.maxTouchPoints > 0 || window.innerWidth < 900;
  });
  const [helpOpen, setHelpOpen] = useState(false);
  const helpOpenRef = useRef(false);
  const isTouchDevice =
    typeof window !== 'undefined' &&
    ((window.matchMedia?.('(pointer: coarse)').matches ?? false) ||
      navigator.maxTouchPoints > 0 ||
      window.innerWidth < 900);

  useEffect(() => {
    helpOpenRef.current = helpOpen;
  }, [helpOpen]);

  useEffect(() => {
    fullscreenScreenRef.current = fullscreenScreenId;
  }, [fullscreenScreenId]);

  useEffect(() => {
    officeOpenRef.current = officeOpen;
  }, [officeOpen]);

  // Two-Hand & One-Hand Webcam Gesture Control state
  const [handStatus, setHandStatus] = useState<HandTrackingStatus>('off');
  const [handError, setHandError] = useState<string | null>(null);
  const [handFrame, setHandFrame] = useState<HandTrackingFrame>(EMPTY_HAND_FRAME);
  const [handSnappedId, setHandSnappedId] = useState<string | null>(null);
  const [hoveredUiLabel, setHoveredUiLabel] = useState<string | null>(null);
  const [hoveredUiIsSlider, setHoveredUiIsSlider] = useState(false);
  const [handClickFlash, setHandClickFlash] = useState(false);
  const [reticlePos, setReticlePos] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.5 });

  const hoveredUiElRef = useRef<HTMLElement | null>(null);
  const clickFlashTimerRef = useRef<number | null>(null);
  const clearHandUiHover = useCallback(() => {
    if (hoveredUiElRef.current) {
      hoveredUiElRef.current.removeAttribute('data-hand-hover');
      hoveredUiElRef.current.removeAttribute('data-hand-click');
      hoveredUiElRef.current = null;
    }
    setHoveredUiLabel(null);
    setHoveredUiIsSlider(false);
  }, []);

  useEffect(() => {
    const container = canvasMountRef.current;
    // Recreate any engine a previous cleanup disposed and nulled out.
    if (!simRef.current) simRef.current = new RouterSimulation();
    if (!dbRef.current) dbRef.current = new DbTelemetryEngine();
    if (!soundRef.current) soundRef.current = new SoundEngine();
    if (!officeRef.current) officeRef.current = createMainOffice();
    const sim = simRef.current;
    const dbEngine = dbRef.current;
    const sound = soundRef.current;
    const office = officeRef.current;
    if (!container) return;

    let controller: RouterSceneController | null = null;
    try {
      controller = new RouterSceneController(container, sim, dbEngine, sound, {
        onSelectEntity: (id) => setSelectedId(id),
        onHoverEntity: (id) => setHoveredId(id),
        onLabelsUpdate: (nextLabels) => setLabels(nextLabels),
        onToggleRoomLights: (nextOn) =>
          setControls((prev) => ({ ...prev, roomLightsOn: nextOn })),
        onOpenScreen: (targetId) => {
          if (targetId === 'main-office') {
            setOfficeOpen(true);
            return;
          }
          setFullscreenScreenId(targetId);
        },
        onContextLost: (lost) => setWebglError(lost),
        onPointerLockChange: (locked) => setPointerLocked(locked),
      });
      sceneRef.current = controller;
      // Link the office data layer to the 3D Main Server & Cache optical conduits.
      controller.attachOffice(office);
    } catch (err) {
      console.error('[RouterScene] 3D scene failed to initialise:', err);
      setWebglError(true);
    }

    // Real-time aggregate metrics (data.kouzu.in): PostgreSQL -> DB vault, server cache +
    // DB counters -> Main Office main server & cache screens. WebSocket push, REST fallback.
    const metrics = new KouzuMetricsClient();
    let houseSeq = 0;
    const unsubMetrics = metrics.onSnapshot((snap, prev) => {
      dbEngine.ingestLiveMetrics(metricsToDbPayload(snap, prev), KOUZU_METRICS_BASE_URL);
      office.setLiveMetrics(metricsToCacheStats(snap), metricsToDatabaseStats(snap));
      setLiveMetricsState(snap);
      const entry = buildHouseLogEntry(snap, prev, ++houseSeq);
      setHouseLog((log) => [entry, ...log].slice(0, HOUSE_LOG_MAX));
    });
    const unsubMetricsStatus = metrics.onStatus((status) => {
      setMetricsStatus(status);
      if (status === 'offline') {
        const offlineEntry: HouseLogEntry = {
          id: `H-${String(++houseSeq).padStart(5, '0')}`,
          time: new Date().toISOString(),
          level: 'warn',
          text: 'Metrics stream unreachable · retrying',
        };
        setHouseLog((log) => [offlineEntry, ...log].slice(0, HOUSE_LOG_MAX));
        dbEngine.markLiveMetricsDown('data.kouzu.in metrics unreachable - showing simulated values.');
        office.setLiveMetrics(null, null);
      }
    });
    metrics.start();

    // Immediate UI sync whenever live Swarm cluster topology changes (e.g. initial snapshot)
    const unsubTopology = sim.onTopologyChange((liveNodes) => {
      setNodes(liveNodes.map((n) => ({ ...n })));
      setLogs([...sim.logs]);
      setSummary(sim.getSummary());
    });

    const unsubDb = dbEngine.subscribe(() => {
      setDbSummary(dbEngine.getSummary());
      setDbShards(dbEngine.shards.map((s) => ({ ...s })));
      setDbQueries([...dbEngine.queries]);
      setDbConfig(dbEngine.getConfig());
    });

    // The Main Office is the single hub every office screen reads from.
    const unsubOffice = office.subscribe((snapshot) => {
      setOfficeSnapshot(snapshot);
    });
    void office.warmUp();
    void office.db.list(60).then((rows) => setOfficeRecords(rows)).catch(() => undefined);
    const officeTimer = window.setInterval(() => {
      office.step(0.4);
    }, 400);

    const extractControlLabel = (el: HTMLElement): string => {
      const raw =
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.textContent?.replace(/\s+/g, ' ').trim() ||
        'Control';
      return raw.length > 28 ? `${raw.slice(0, 27)}…` : raw;
    };

    const handCtrl = new HandGestureController(
      (frame) => {
        setHandFrame(frame);

        // Live DOM Hit-Testing so the user can point & pinch-click any Control Panel or Modal button
        let hitControl: HTMLElement | null = null;
        if (frame.detected && frame.handCount === 1) {
          const px = frame.cursorX * window.innerWidth;
          const py = frame.cursorY * window.innerHeight;
          const stack = document.elementsFromPoint(px, py);
          for (const node of stack) {
            if (!(node instanceof HTMLElement)) continue;
            const uiRoot = node.closest('[data-hand-ui="true"]');
            if (!uiRoot) continue;
            const interactive = node.closest(
              'button:not(:disabled), [role="switch"]:not([aria-disabled="true"]), [role="tab"]:not([aria-disabled="true"])'
            );
            if (interactive instanceof HTMLElement && uiRoot.contains(interactive)) {
              hitControl = interactive;
              break;
            }
          }
        }

        if (hitControl !== hoveredUiElRef.current) {
          if (hoveredUiElRef.current) {
            hoveredUiElRef.current.removeAttribute('data-hand-hover');
            hoveredUiElRef.current.removeAttribute('data-hand-click');
          }
          hoveredUiElRef.current = hitControl;
          if (hitControl) {
            hitControl.setAttribute('data-hand-hover', 'true');
            setHoveredUiLabel(extractControlLabel(hitControl));
            setHoveredUiIsSlider(false);
          } else {
            setHoveredUiLabel(null);
            setHoveredUiIsSlider(false);
          }
        }

        const isOverUi = Boolean(hitControl);
        const pick = sceneRef.current?.applyHandFrame(frame, isOverUi);

        if (hitControl) {
          setHandSnappedId(null);
          setReticlePos({ x: frame.cursorX, y: frame.cursorY });

          if (frame.pinchJustClicked) {
            hitControl.setAttribute('data-hand-click', 'true');
            hitControl.click();
            soundRef.current?.playUiClick();
            setHandClickFlash(true);
            if (clickFlashTimerRef.current) window.clearTimeout(clickFlashTimerRef.current);
            const clickedEl = hitControl;
            clickFlashTimerRef.current = window.setTimeout(() => {
              clickedEl.removeAttribute('data-hand-click');
              setHandClickFlash(false);
            }, 220);
          }
        } else if (pick) {
          setHandSnappedId(pick.hoveredId);
          setReticlePos({
            x: pick.snappedScreenX !== null ? pick.snappedScreenX : frame.cursorX,
            y: pick.snappedScreenY !== null ? pick.snappedScreenY : frame.cursorY,
          });
        }
      },
      (errMsg) => {
        clearHandUiHover();
        setHandError(errMsg);
        setHandStatus('error');
        sceneRef.current?.setHandControlActive(false);
      }
    );
    handCtrlRef.current = handCtrl;

    const uiTimer = window.setInterval(() => {
      // Nothing is visible while the tab is backgrounded: skip the state churn (and the
      // React re-render it triggers) until the page is shown again.
      if (typeof document !== 'undefined' && document.hidden) return;
      setNodes(sim.nodes.map((n) => ({ ...n })));
      setLogs([...sim.logs]);
      setSummary(sim.getSummary());
      setDbSummary(dbEngine.getSummary());
      setDbShards(dbEngine.shards.map((s) => ({ ...s })));
      setDbQueries([...dbEngine.queries]);
      // Feed the office video wall (office stats + the live router summary).
      sceneRef.current?.updateOfficeSnapshot(office.getSnapshot(), sim.getSummary());
    }, 250);

    return () => {
      unsubTopology();
      unsubDb();
      unsubOffice();
      unsubMetrics();
      unsubMetricsStatus();
      metrics.stop();
      window.clearInterval(uiTimer);
      window.clearInterval(officeTimer);
      if (clickFlashTimerRef.current) window.clearTimeout(clickFlashTimerRef.current);
      clearHandUiHover();
      handCtrl.dispose();
      handCtrlRef.current = null;
      controller?.dispose();
      sceneRef.current = null;
      dbEngine.dispose();
      sim.dispose();
      sound.dispose();
      office.dispose();
      // Null the refs so a remount builds fresh engines instead of reusing disposed ones.
      dbRef.current = null;
      simRef.current = null;
      soundRef.current = null;
      officeRef.current = null;
    };
  }, [clearHandUiHover]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((c) => !c);
      } else if (e.key === 'l' || e.key === 'L') {
        sceneRef.current?.toggleRoomLights(true);
      } else if (e.key === 'g' || e.key === 'G') {
        setControls((prev) => {
          const next = !prev.fanRgbOn;
          sceneRef.current?.setFanRgb(next);
          soundRef.current?.playUiClick();
          return { ...prev, fanRgbOn: next };
        });
      } else if (e.key === 'f' || e.key === 'F') {
        sceneRef.current?.togglePointerLock();
        setControls((prev) => ({ ...prev, cameraMode: 'fpp', autoOrbit: false }));
      } else if (e.key === 'o' || e.key === 'O') {
        sceneRef.current?.exitPointerLock();
        setOfficeOpen((open) => !open);
      } else if (e.key === 'j' || e.key === 'J') {
        setShowJoystick((s) => !s);
      } else if (e.key === 'v' || e.key === 'V') {
        setControls((prev) => {
          const nextMode: CameraMode = prev.cameraMode === 'fpp' ? 'orbit' : 'fpp';
          sceneRef.current?.setCameraMode(nextMode);
          return {
            ...prev,
            cameraMode: nextMode,
            autoOrbit: nextMode === 'fpp' ? false : prev.autoOrbit,
          };
        });
      } else if (e.key === 'r' || e.key === 'R') {
        sceneRef.current?.resetView();
        setSelectedId(null);
        setHoveredId(null);
        setFullscreenScreenId(null);
        if (simRef.current) simRef.current.paused = false;
        setControls((prev) => ({
          ...prev,
          paused: false,
          autoOrbit: false,
          cameraPreset: 'orbital',
        }));
      } else if (e.key === 'p' || e.key === 'P') {
        setControls((prev) => {
          const nextPaused = !prev.paused;
          if (simRef.current) simRef.current.paused = nextPaused;
          return { ...prev, paused: nextPaused };
        });
      } else if (e.key === '1') {
        sceneRef.current?.setCameraPreset('orbital');
        setControls((prev) => ({ ...prev, cameraPreset: 'orbital' }));
      } else if (e.key === '2') {
        sceneRef.current?.setCameraPreset('core');
        setControls((prev) => ({ ...prev, cameraPreset: 'core' }));
      } else if (e.key === '3') {
        sceneRef.current?.setCameraPreset('tactical');
        setControls((prev) => ({ ...prev, cameraPreset: 'tactical' }));
      } else if (e.key === '4') {
        sceneRef.current?.setCameraPreset('low-angle');
        setControls((prev) => ({ ...prev, cameraPreset: 'low-angle' }));
      } else if (e.key === '5') {
        sceneRef.current?.setCameraPreset('db-vault');
        setControls((prev) => ({ ...prev, cameraPreset: 'db-vault' }));
      } else if (e.key === '6') {
        sceneRef.current?.setCameraPreset('main-office');
        setControls((prev) => ({ ...prev, cameraPreset: 'main-office' }));
      } else if (e.key === '+' || e.key === '=') {
        sceneRef.current?.zoomByStep('in');
      } else if (e.key === '-' || e.key === '_') {
        sceneRef.current?.zoomByStep('out');
      } else if (e.key === '?' || (e.key === '/' && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        sceneRef.current?.exitPointerLock();
        setHelpOpen((open) => !open);
      } else if (e.key === 'Escape') {
        if (officeOpenRef.current) {
          setOfficeOpen(false);
          return;
        }
        if (helpOpenRef.current) {
          setHelpOpen(false);
          return;
        }
        if (fullscreenScreenRef.current) {
          setFullscreenScreenId(null);
          return;
        }
        setSelectedId(null);
        sceneRef.current?.setSelectedEntity(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleToggleHandControl = useCallback(async () => {
    const ctrl = handCtrlRef.current;
    if (!ctrl) return;

    if (handStatus === 'active' || handStatus === 'initializing') {
      ctrl.stop();
      clearHandUiHover();
      setHandStatus('off');
      setHandError(null);
      setHandSnappedId(null);
      sceneRef.current?.setHandControlActive(false);
      return;
    }

    setHandError(null);
    setHandStatus('initializing');
    const started = await ctrl.start();
    if (started) {
      setHandStatus('active');
      sceneRef.current?.setHandControlActive(true);
    }
  }, [handStatus, clearHandUiHover]);

  const handleStopHandControl = useCallback(() => {
    handCtrlRef.current?.stop();
    clearHandUiHover();
    setHandStatus('off');
    setHandError(null);
    setHandSnappedId(null);
    sceneRef.current?.setHandControlActive(false);
  }, [clearHandUiHover]);

  const handleReconnect = useCallback(() => {
    simRef.current?.reconnectNow();
    if (simRef.current) {
      setSummary(simRef.current.getSummary());
    }
  }, []);

  const handleResetView = useCallback(() => {
    sceneRef.current?.resetView();
    setSelectedId(null);
    setHoveredId(null);
    setFullscreenScreenId(null);
    if (simRef.current) simRef.current.paused = false;
    setControls((prev) => ({
      ...prev,
      paused: false,
      autoOrbit: false,
      cameraPreset: 'orbital',
    }));
    soundRef.current?.playSelectWhoosh();
  }, []);

  const handleToggleRoomLights = useCallback(() => {
    sceneRef.current?.toggleRoomLights(true);
  }, []);

  const handleToggleFanRgb = useCallback(() => {
    setControls((prev) => {
      const next = !prev.fanRgbOn;
      sceneRef.current?.setFanRgb(next);
      soundRef.current?.playUiClick();
      return { ...prev, fanRgbOn: next };
    });
  }, []);

  const handleFocusSwitchboard = useCallback(() => {
    sceneRef.current?.focusSwitchboard();
  }, []);

  const handleToggleAutoOrbit = useCallback(() => {
    setControls((prev) => {
      const next = !prev.autoOrbit;
      sceneRef.current?.setAutoOrbit(next);
      return {
        ...prev,
        autoOrbit: next,
        cameraMode: next ? 'orbit' : prev.cameraMode,
      };
    });
  }, []);

  const handleSelectCameraMode = useCallback((mode: CameraMode) => {
    sceneRef.current?.setCameraMode(mode);
    setControls((prev) => ({
      ...prev,
      cameraMode: mode,
      autoOrbit: mode === 'fpp' ? false : prev.autoOrbit,
    }));
  }, []);

  const handleTogglePointerLock = useCallback(() => {
    sceneRef.current?.togglePointerLock();
    setControls((prev) => ({ ...prev, cameraMode: 'fpp', autoOrbit: false }));
  }, []);

  const handleToggleJoystick = useCallback(() => {
    setShowJoystick((prev) => !prev);
  }, []);

  const handleJoystickMove = useCallback(
    (strafeX: number, forwardY: number, sprint: boolean) => {
      sceneRef.current?.setVirtualJoystick(strafeX, forwardY, sprint);
    },
    []
  );

  const handleJoystickJump = useCallback(() => {
    sceneRef.current?.triggerJump();
  }, []);

  const handleJoystickCrouch = useCallback((crouching: boolean) => {
    sceneRef.current?.setVirtualCrouch(crouching);
  }, []);

  const handleOpenHelp = useCallback(() => {
    sceneRef.current?.exitPointerLock();
    setHelpOpen(true);
  }, []);

  const handleToggleSound = useCallback(() => {
    setControls((prev) => {
      const next = !prev.soundEnabled;
      soundRef.current?.setEnabled(next);
      return { ...prev, soundEnabled: next };
    });
  }, []);

  const handleToggleAudioChannel = useCallback((key: keyof AudioChannelConfig) => {
    setControls((prev) => {
      const nextChannels: AudioChannelConfig = {
        ...prev.audioChannels,
        [key]: !prev.audioChannels[key],
      };
      soundRef.current?.setChannels(nextChannels);
      if (!prev.soundEnabled && nextChannels[key]) {
        soundRef.current?.setEnabled(true);
        return { ...prev, soundEnabled: true, audioChannels: nextChannels };
      }
      return { ...prev, audioChannels: nextChannels };
    });
  }, []);

  const handleSelectCameraPreset = useCallback((preset: CameraPreset) => {
    sceneRef.current?.setCameraPreset(preset);
    setControls((prev) => ({ ...prev, cameraPreset: preset }));
  }, []);

  const handleOpenScreen = useCallback((id: string) => {
    sceneRef.current?.exitPointerLock();
    setFullscreenScreenId(id);
  }, []);

  const handleSelectEntity = useCallback((id: string | null) => {
    setSelectedId(id);
    sceneRef.current?.setSelectedEntity(id);
  }, []);

  const handleFocusEntity = useCallback((id: string) => {
    setSelectedId(id);
    sceneRef.current?.focusEntity(id, true);
    soundRef.current?.playSelectWhoosh();
  }, []);

  const handleLabelHover = useCallback((id: string | null) => {
    setHoveredId(id);
    sceneRef.current?.setExternalHoverEntity(id);
  }, []);

  const handleOpenOffice = useCallback(() => {
    sceneRef.current?.exitPointerLock();
    setOfficeOpen(true);
  }, []);

  /** Manual lookup from the Main Office panel: cache -> database -> not found. */
  const handleOfficeLookup = useCallback(async (id: string) => {
    const office = officeRef.current;
    if (!office) return null;
    return office.lookup(id);
  }, []);

  const handleRefreshRouterProfile = useCallback(() => {
    void officeRef.current?.refreshRouterProfile();
  }, []);

  const handleConfigureDbAdapter = useCallback((cfg: DbAdapterConfig) => {
    dbRef.current?.configureAdapter(cfg);
    if (dbRef.current) {
      setDbConfig(dbRef.current.getConfig());
      setDbSummary(dbRef.current.getSummary());
    }
  }, []);

  const snappedTargetLabel =
    handSnappedId === 'router'
      ? 'Swarm Main Router'
      : handSnappedId === 'office-main-server'
        ? 'OMEGA-CORE Main Server'
        : handSnappedId === 'office-cache-storage'
          ? 'L1 NVMe Cache Storage'
          : handSnappedId === 'switchboard'
            ? 'Room Lights Switchboard'
            : handSnappedId === 'db-cluster'
              ? 'Exascale DB Vault'
          : handSnappedId && handSnappedId.startsWith('db-exa-')
            ? (() => {
                const s = dbShards.find((sh) => sh.id === handSnappedId);
                return s ? `${s.code} · ${s.name}` : null;
              })()
            : handSnappedId
              ? (() => {
                  const n = nodes.find((node) => node.id === handSnappedId);
                  return n ? `${n.code} · ${n.name}` : null;
                })()
              : null;

  return (
    <TooltipProvider>
      <main className="relative h-[100dvh] w-screen overflow-hidden bg-background">
        <h1 className="sr-only-heading">Aether Mesh live router visualizer</h1>
        <div
          ref={canvasMountRef}
          className="absolute inset-0 h-full w-full"
          aria-label="3D Realistic Swarm Router Server Room with Fiber-Optic Cables, Cooling Pipes, and Switchboard"
        />

        {webglError && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#060912]/95 p-6">
            <Card className="w-full max-w-md gap-4 border-border/90 bg-[#0d1424] p-5">
              <Alert variant="warning">
                <AlertFill />
                <div className="flex flex-col gap-1">
                  <AlertTitle className="font-heading text-base font-semibold">
                    3D Graphics Context Unavailable
                  </AlertTitle>
                  <AlertDescription className="text-muted-foreground">
                    WebGL rendering is paused or unsupported in this browser session. Reload the
                    page or enable hardware acceleration to restore the 3D viewport.
                  </AlertDescription>
                </div>
              </Alert>
              <div className="flex justify-end">
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => window.location.reload()}
                >
                  <RefreshFill className="size-3.5" />
                  <span>Reload Viewport</span>
                </Button>
              </div>
            </Card>
          </div>
        )}

        {controls.showLabels && !webglError && (
          <NodeLabelsOverlay
            labels={labels}
            selectedId={selectedId}
            hoveredId={hoveredId ?? handSnappedId}
            onSelect={handleFocusEntity}
            onHover={handleLabelHover}
          />
        )}

        <HandControlOverlay
          status={handStatus}
          errorMessage={handError}
          frame={handFrame}
          snappedTargetId={handSnappedId}
          snappedTargetLabel={snappedTargetLabel}
          hoveredUiLabel={hoveredUiLabel}
          hoveredUiIsSlider={hoveredUiIsSlider}
          handClickFlash={handClickFlash}
          reticleX={reticlePos.x}
          reticleY={reticlePos.y}
          onStop={handleStopHandControl}
        />

        {pointerLocked && !fullscreenScreenId && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center"
          >
            <div
              className={`rounded-full transition-all duration-150 ${
                hoveredId
                  ? 'size-3.5 border-2 border-sky-400 bg-sky-400/35 shadow-[0_0_10px_rgba(56,189,248,0.85)]'
                  : 'size-1.5 bg-white/85 shadow-[0_0_6px_rgba(0,0,0,0.9)]'
              }`}
            />
          </div>
        )}

        <MobileJoystickOverlay
          visible={
            showJoystick &&
            !fullscreenScreenId &&
            !helpOpen &&
            !webglError &&
            !pointerLocked
          }
          cameraMode={controls.cameraMode}
          dockCollapsed={dockCollapsed}
          onMove={handleJoystickMove}
          onJump={handleJoystickJump}
          onToggleCrouch={handleJoystickCrouch}
        />

        {dockCollapsed && !fullscreenScreenId && !helpOpen && !pointerLocked && (
          <div data-hand-ui="true" className="fixed right-4 top-4 z-20">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleOpenHelp}
              aria-label="Show PC and Mobile controls"
              className="h-9 rounded-lg border border-white/14 bg-[#0d1424]/95 px-3 text-xs font-medium text-foreground shadow-lg hover:bg-[#141d31]"
            >
              <span className="font-mono font-semibold text-sky-400">?</span>
              <span>Controls</span>
            </Button>
          </div>
        )}

        <BottomControlDock
          liveMetrics={liveMetrics}
          houseLog={houseLog}
          metricsStatus={metricsStatus}
          controls={controls}
          nodes={nodes}
          summary={summary}
          dbSummary={dbSummary}
          dbShards={dbShards}
          selectedId={selectedId}
          collapsed={dockCollapsed}
          handStatus={handStatus}
          pointerLocked={pointerLocked}
          showJoystick={showJoystick}
          onToggleCollapse={() => setDockCollapsed((c) => !c)}
          onToggleHandControl={handleToggleHandControl}
          onToggleRoomLights={handleToggleRoomLights}
          onToggleFanRgb={handleToggleFanRgb}
          onFocusSwitchboard={handleFocusSwitchboard}
          onResetView={handleResetView}
          onReconnect={handleReconnect}
          onToggleAutoOrbit={handleToggleAutoOrbit}
          onToggleSound={handleToggleSound}
          onToggleAudioChannel={handleToggleAudioChannel}
          onSelectCameraMode={handleSelectCameraMode}
          onTogglePointerLock={handleTogglePointerLock}
          onToggleJoystick={handleToggleJoystick}
          onOpenOffice={handleOpenOffice}
          onOpenHelp={handleOpenHelp}
          onSelectCameraPreset={handleSelectCameraPreset}
          onSelectEntity={handleSelectEntity}
          onFocusEntity={handleFocusEntity}
          onOpenScreen={handleOpenScreen}
        />

        <MainOfficePanel
          open={officeOpen}
          snapshot={officeSnapshot}
          records={officeRecords}
          nodes={nodes}
          summary={summary}
          onLookup={handleOfficeLookup}
          onRefreshRouterProfile={handleRefreshRouterProfile}
          onClose={() => setOfficeOpen(false)}
        />

        <ControlsHelpModal
          open={helpOpen}
          defaultPlatform={isTouchDevice || showJoystick ? 'mobile' : 'pc'}
          onClose={() => setHelpOpen(false)}
        />

        <FullscreenScreenModal
          screenId={fullscreenScreenId}
          summary={summary}
          nodes={nodes}
          logs={logs}
          dbSummary={dbSummary}
          dbShards={dbShards}
          dbQueries={dbQueries}
          dbConfig={dbConfig}
          onConfigureDbAdapter={handleConfigureDbAdapter}
          onSelectScreen={setFullscreenScreenId}
          onFocus3D={handleFocusEntity}
          onReconnect={handleReconnect}
          onClose={() => setFullscreenScreenId(null)}
        />
      </main>
    </TooltipProvider>
  );
}
