export type CameraPreset =
  | 'orbital'
  | 'tactical'
  | 'core'
  | 'low-angle'
  | 'db-vault'
  /** Inside the MAIN OFFICE premises, looking at the live video wall. */
  | 'main-office';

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
  /** Availability zone the shard runs in, e.g. "ap-south-1a". */
  region: string;
  /** Storage engine family powering this shard. */
  engine: DbShardEngine;
  /** Exact engine build string, e.g. "16.4". */
  version: string;
  /** Seconds since the shard process last restarted. */
  uptimeSec: number;
  /** Open client connections currently held by the shard. */
  connections: number;
  /** Sustained read throughput in MB/s. */
  readMBps: number;
  /** Sustained write throughput in MB/s. */
  writeMBps: number;
  /** ISO-8601 timestamp of the last completed backup/snapshot. */
  lastBackupAt: string;
}

/** Storage engine families used by the DB vault shards. */
export type DbShardEngine = 'postgres-16' | 'scylla-5' | 'clickhouse-24';

export interface DbQueryLogEntry {
  id: string;
  timestamp: string;
  op: 'SELECT' | 'INSERT' | 'UPDATE' | 'SYNC';
  targetShard: string;
  durationMs: number;
  rowsAffected: number;
  ok: boolean;
  /** Cache outcome for the lookup that produced this query, when it went through the Main Office. */
  cacheStatus?: 'HIT' | 'MISS' | 'NOT_FOUND';
  /** Client/session that issued the query, e.g. "svc-billing-03". */
  clientId?: string;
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

// ---------------------------------------------------------------------------
// Main Office data layer models (cache -> database -> not found)
// ---------------------------------------------------------------------------

/** Business record kinds filed in the office records store. */
export type OfficeRecordKind = 'customer' | 'order' | 'device' | 'invoice';

/** One business record as stored in the database layer (dummy today, real endpoint later). */
export interface OfficeRecord {
  /** Stable record id with a kind prefix, e.g. "CUS-1001", "ORD-20417". */
  id: string;
  /** Which family of record this is. */
  kind: OfficeRecordKind;
  /** Human-readable headline shown in tables. */
  title: string;
  /** Team or person responsible for the record. */
  owner: string;
  /** Region the record is homed in, e.g. "ap-south-1". */
  region: string;
  /** ISO-8601 creation timestamp. */
  createdAt: string;
  /** ISO-8601 last-modification timestamp. */
  updatedAt: string;
  /** Optimistic-concurrency version, increments on every write. */
  version: number;
  /** Serialized size of the record in bytes (used for cache accounting). */
  sizeBytes: number;
  /** Free-form labels, e.g. ["priority", "emea"]. */
  tags: string[];
  /** Kind-specific flat fields (amounts, statuses, serials...). */
  payload: Record<string, string | number>;
}

/** One slot in the cache layer. */
export interface CacheEntry<T> {
  /** Cache key (the record id). */
  key: string;
  /** Cached value. */
  value: T;
  /** Epoch ms when the value was stored. */
  storedAt: number;
  /** Epoch ms after which the entry is treated as expired. */
  expiresAt: number;
  /** Number of reads served from this entry. */
  hits: number;
  /** Approximate size of the value in bytes. */
  sizeBytes: number;
}

/** Aggregate counters of the cache layer. */
export interface CacheStats {
  /** Live entries currently stored. */
  entries: number;
  /** Maximum entries before LRU eviction. */
  capacity: number;
  /** Reads served from cache. */
  hits: number;
  /** Reads that had to go elsewhere (absent or expired). */
  misses: number;
  /** Entries dropped because capacity was reached. */
  evictions: number;
  /** Entries dropped because their TTL elapsed. */
  expirations: number;
  /** hits / (hits + misses) as a percentage, one decimal. */
  hitRatePct: number;
}

/** Counters of the database layer. */
export interface DatabaseStats {
  /** Total reads sent to the data source. */
  reads: number;
  /** Reads that returned a record. */
  found: number;
  /** Reads that returned nothing. */
  notFound: number;
  /** Reads that threw (endpoint down, bad response). */
  errors: number;
  /** Mean latency of DB reads in ms, one decimal. */
  avgLatencyMs: number;
}

/** Where a lookup was ultimately answered from. */
export type LookupSource = 'cache' | 'database' | 'none';

/** Outcome of one Main Office lookup. */
export type LookupResult<T> =
  | { status: 'HIT'; source: 'cache'; record: T; latencyMs: number }
  | { status: 'MISS_DB_HIT'; source: 'database'; record: T; latencyMs: number }
  | { status: 'NOT_FOUND'; source: 'none'; id: string; latencyMs: number; message: string };

/** Status tag of a lookup result. */
export type LookupStatus = LookupResult<unknown>['status'];

/** A person working in the main office. */
export interface OfficeStaff {
  /** Staff id, e.g. "STF-04". */
  id: string;
  /** Display name. */
  name: string;
  /** Job function. */
  role: 'clerk' | 'cache-keeper' | 'db-archivist' | 'router-operator';
  /** Desk the person is currently stationed at. */
  desk: 'cache' | 'database' | 'router';
  /** What the person is doing right now. */
  state: 'idle' | 'searching-cache' | 'walking-to-db' | 'filing';
  /** Record they are working on, or null when idle. */
  currentRecordId: string | null;
}

/** One line of the office activity log. */
export interface OfficeActivity {
  /** Activity id, e.g. "ACT-000123". */
  id: string;
  /** Epoch ms the lookup finished. */
  at: number;
  /** Staff member who ran the lookup ("operator" for manual UI lookups). */
  staffId: string;
  /** Record id that was requested. */
  recordId: string;
  /** Outcome of the lookup. */
  result: LookupStatus;
  /** End-to-end latency of the lookup in ms. */
  latencyMs: number;
}

/** One physical/logical port of the router device. */
export interface RouterInterfaceInfo {
  /** Interface name, e.g. "xe-0/0/1". */
  name: string;
  /** Negotiated link speed in Mbps. */
  speedMbps: number;
  /** Current receive rate in Mbps. */
  rxMbps: number;
  /** Current transmit rate in Mbps. */
  txMbps: number;
  /** Link state. */
  up: boolean;
}

/** Hardware/device profile of the edge router (dummy until a real endpoint is supplied). */
export interface RouterDeviceProfile {
  /** Device id in inventory, e.g. "RTR-EDGE-01". */
  id: string;
  /** Hardware model. */
  model: string;
  /** Hardware vendor. */
  vendor: string;
  /** Running firmware/OS version. */
  firmware: string;
  /** Chassis serial number. */
  serial: string;
  /** Out-of-band management IP. */
  mgmtIp: string;
  /** Public WAN IP. */
  wanIp: string;
  /** Seconds since last boot. */
  uptimeSec: number;
  /** Control-plane CPU utilisation 0..100. */
  cpuPct: number;
  /** Memory utilisation 0..100. */
  memPct: number;
  /** Chassis temperature in °C. */
  tempC: number;
  /** Interface table. */
  interfaces: RouterInterfaceInfo[];
  /** DHCP/ARP clients currently attached. */
  connectedClients: number;
  /** ISO-8601 time the profile was last refreshed. */
  lastSeenAt: string;
}
