export type CameraPreset = 'orbital' | 'tactical' | 'core' | 'low-angle' | 'db-vault';

export type CameraMode = 'fpp' | 'orbit';

export type NodeStatus = 'healthy' | 'elevated' | 'overloaded' | 'paused' | 'offline';

export type PacketType = 'api' | 'stream' | 'compute' | 'auth';

export type SwarmConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'error';

export type DbAdapterMode = 'sim' | 'websocket' | 'rest';

export type DbConnectionStatus = 'sim' | 'connecting' | 'live' | 'error';

export type DbShardRole = 'PRIMARY' | 'REPLICA' | 'ANALYTICS' | 'ARCHIVE';

export type DbShardStatus = 'online' | 'busy' | 'syncing' | 'degraded';

export interface DbShardNodeState {
  id: string; // e.g. "db-exa-01"
  code: string; // e.g. "DB-EXA-01"
  name: string;
  role: DbShardRole;
  status: DbShardStatus;
  cpuLoad: number; // 0..100
  iops: number;
  storagePct: number; // 0..100
  tempC: number;
  activeQueries: number;
  replicationLagMs: number;
}

export interface DbQueryLogEntry {
  id: string;
  timestamp: string;
  op: 'SELECT' | 'INSERT' | 'UPDATE' | 'SYNC';
  targetShard: string;
  durationMs: number;
  rowsAffected: number;
  ok: boolean;
}

export interface DbClusterSummary {
  mode: DbAdapterMode;
  connectionStatus: DbConnectionStatus;
  endpointUrl: string;
  lastError: string | null;
  qps: number;
  readsPerSec: number;
  writesPerSec: number;
  p99LatencyMs: number;
  activeConnections: number;
  cacheHitPct: number;
  replicationLagMs: number;
  storageUsedTb: number;
  storageTotalTb: number;
  coolantTempC: number;
  clusterLoad: number; // 0..100
  lastUpdateMs: number;
}

export interface DbAdapterConfig {
  mode: DbAdapterMode;
  endpointUrl: string;
  pollIntervalMs: number;
}

/** Optional normalized payload a real DB WebSocket or REST endpoint can emit */
export interface ExternalDbPayload {
  qps?: number;
  readsPerSec?: number;
  writesPerSec?: number;
  p99LatencyMs?: number;
  activeConnections?: number;
  cacheHitPct?: number;
  replicationLagMs?: number;
  storageUsedTb?: number;
  storageTotalTb?: number;
  coolantTempC?: number;
  shards?: Array<Partial<DbShardNodeState> & { id?: string; code?: string }>;
  queries?: Array<Partial<DbQueryLogEntry>>;
}

export type HandGestureType =
  | 'none'
  | 'two-hand-zoom' // Two hands spread apart / bring together: zoom in & out
  | 'orbit'         // One open hand: orbit camera left/right/up/down
  | 'point'         // 1 finger (index): aim reticle at server / switchboard
  | 'pinch-zoom'    // Pinch & hold: drag up = zoom in, drag down = zoom out (quick pinch = select)
  | 'height'        // 2 fingers (index + middle): move up/down to raise/lower height
  | 'hold';         // Closed fist: hold camera steady

export type HandTrackingStatus = 'off' | 'initializing' | 'active' | 'error';

export interface AudioChannelConfig {
  fans: boolean;
  pipes: boolean;
  beeps: boolean;
  sfx: boolean;
  music: boolean;
}

export interface HandLandmark2D {
  x: number; // mirrored 0..1 screen X
  y: number; // 0..1 screen Y
  z: number;
}

export interface HandTrackingFrame {
  detected: boolean;
  handCount: number; // 0, 1, or 2
  gesture: HandGestureType;
  cursorX: number; // 0..1 normalized viewport X
  cursorY: number; // 0..1 normalized viewport Y
  pinchStrength: number; // 0..1
  pinchJustClicked: boolean; // True on single pinch tap
  pinchDoubleClicked: boolean; // True on double-pinch within 750ms
  pinchTapPending: boolean; // True while waiting for 2nd tap of double-pinch
  deltaX: number; // smoothed horizontal movement
  deltaY: number; // smoothed vertical movement
  zoomDelta: number; // + zoom in, - zoom out
  heightDelta: number; // + raise camera, - lower camera
  twoHandSpread: number; // 0..1 normalized distance between hands
  hands: HandLandmark2D[][]; // 0, 1, or 2 sets of 21 landmarks
}

/** Raw instance object from wss://swarm.kouzu.in/ws/swarm */
export interface SwarmInstancePayload {
  url: string;
  name: string;
  health: string;
  paused: boolean;
  takes_new_work: boolean;
  id_share_pct: number;
  in_queue: number;
  permanent: boolean;
}

/** Raw routing event object from wss://swarm.kouzu.in/ws/swarm */
export interface SwarmEventPayload {
  seq: number;
  ts: number;
  status: number;
  front: boolean;
  routes: Record<string, number>;
}

/** Raw WebSocket message from wss://swarm.kouzu.in/ws/swarm */
export interface SwarmWsPayload {
  seq: number;
  requests_1m: number;
  requests_total: number;
  instances: SwarmInstancePayload[];
  events: SwarmEventPayload[];
}

export interface ServerNodeState {
  id: string; // Real instance url, e.g. "node-0"
  code: string; // Compact uppercase label, e.g. "NODE-0"
  name: string; // Real instance name, e.g. "Node 0"
  health: string; // Real health string ("online" | "down" | etc.)
  paused: boolean;
  takesNewWork: boolean;
  permanent: boolean;
  idSharePct: number; // Real id_share_pct
  inQueue: number; // Real in_queue
  angle: number;
  accentHex: string;
  online: boolean;
  load: number; // Real computed load 0..100 derived from live queue + live routed work rate
  rps: number; // Real work items per minute routed to this instance (or scaled live rate)
  workItems1m: number; // Real work units routed to this node in the last 60s
  totalHandled: number; // Real work items observed routed to this node
  errorCount: number; // Real error events (status >= 400) observed on this node
  status: NodeStatus;
}

export interface RequestLogEntry {
  id: string;
  seq: number;
  timestamp: string;
  front: boolean;
  totalUnits: number;
  routeSummary: string;
  routes: Record<string, number>;
  primaryNodeId: string;
  primaryNodeCode: string;
  statusCode: number;
}

export interface RouterSummary {
  seq: number;
  requests1m: number; // Real requests_1m from WS
  requestsTotal: number; // Real requests_total from WS
  totalInQueue: number; // Real sum of in_queue across all instances
  workItems1m: number; // Real total routed work units over last 60s
  liveRps: number; // Real requests/sec derived from requests_1m & recent burst
  activeAgents: number; // Active 3D fiber trunks
  onlineNodes: number; // Real count of health === 'online'
  takingWorkNodes: number; // Real count of takes_new_work === true
  totalNodes: number; // Real total instances count
  coreLoad: number; // Real cluster load 0..100
  spikeActive: boolean; // Real surge detection from live traffic
  spikeReason: string | null;
  connectionStatus: SwarmConnectionStatus;
  endpointUrl: string;
  lastUpdateMs: number;
}

export interface ProjectedLabel {
  id: string;
  label: string;
  sublabel: string;
  status: NodeStatus | 'router';
  load: number;
  x: number;
  y: number;
  visible: boolean;
}

export interface SimControlState {
  paused: boolean;
  autoOrbit: boolean;
  showLabels: boolean;
  soundEnabled: boolean;
  roomLightsOn: boolean;
  fanRgbOn: boolean;
  audioChannels: AudioChannelConfig;
  cameraPreset: CameraPreset;
  cameraMode: CameraMode;
}
