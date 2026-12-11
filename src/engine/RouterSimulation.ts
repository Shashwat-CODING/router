import {
  NodeStatus,
  PacketType,
  RequestLogEntry,
  RouterSummary,
  ServerNodeState,
  SwarmConnectionStatus,
  SwarmEventPayload,
  SwarmInstancePayload,
  SwarmWsPayload,
} from '../types/router';

export const SWARM_WS_URL = 'wss://swarm.kouzu.in/ws/swarm';

export interface DispatchedPacketEvent {
  id: string;
  targetNodeIndex: number;
  packetType: PacketType;
  priority: number; // 0 = normal, 1 = high/front-of-queue/burst
  isReroute: boolean;
}

interface QueuedDispatch {
  releaseAt: number;
  targetNodeId: string;
  packetType: PacketType;
  priority: number;
}

interface RecentWorkRecord {
  tsMs: number;
  totalUnits: number;
  routes: Record<string, number>;
  front: boolean;
}

const NODE_ACCENTS = [
  '#38BDF8',
  '#22D3EE',
  '#34D399',
  '#60A5FA',
  '#2DD4BF',
  '#A78BFA',
  '#F59E0B',
  '#38BDF8',
  '#10B981',
  '#818CF8',
];

function computeRealNodeStatus(
  online: boolean,
  paused: boolean,
  takesNewWork: boolean,
  load: number
): NodeStatus {
  if (!online) return 'offline';
  if (paused || !takesNewWork) return 'paused';
  if (load >= 82) return 'overloaded';
  if (load >= 56) return 'elevated';
  return 'healthy';
}

function formatNodeCode(url: string, name: string): string {
  const m = url.match(/node[-_]?(\d+)/i) || name.match(/(\d+)/);
  if (m) {
    return `ND-${m[1].padStart(2, '0')}`;
  }
  return url.toUpperCase().slice(0, 8);
}

function formatTimestamp(tsSec: number): string {
  // Handle real Unix seconds cleanly even if server clock differs slightly
  const d = new Date(tsSec > 1e12 ? tsSec : tsSec * 1000);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return now.toTimeString().slice(0, 8);
  }
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  const s = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0').slice(0, 2);
  return `${h}:${m}:${s}.${ms}`;
}

/**
 * 100% Real-Data Live Swarm Router Client & Telemetry Engine.
 * Connects directly to wss://swarm.kouzu.in/ws/swarm and drives:
 * - Real dynamic instance count & 3D rack topology (e.g., node-0..node-9)
 * - Real online/down/paused/takes_new_work states
 * - Real in_queue, id_share_pct, requests_1m, requests_total, seq
 * - Real per-route fiber-optic optical pulses whenever real routing events arrive
 * - Real automatic traffic spike detection from live request/work surge
 */
export class RouterSimulation {
  public nodes: ServerNodeState[] = [];
  public logs: RequestLogEntry[] = [];
  public paused = false; // Visual freeze toggle (does not close WS)

  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private disposed = false;

  private connectionStatus: SwarmConnectionStatus = 'connecting';
  private lastUpdateMs = 0;
  private seq = 0;
  private requests1m = 0;
  private requestsTotal = 0;
  private lastSeenEventSeq = 0;
  private activeVisualAgents = 0;

  private topologySignature = '';
  private topologyListeners = new Set<(nodes: ServerNodeState[]) => void>();

  // Real sliding window of recent events for accurate 1m work/node & real spike detection
  private recentEvents: RecentWorkRecord[] = [];
  private perNodeTotalHandled = new Map<string, number>();
  private perNodeErrors = new Map<string, number>();
  private baselineReq1m = 40;
  private spikeUntilMs = 0;
  private spikeReason: string | null = null;

  // Real staggered dispatch queue so multi-node fan-out events animate smoothly down exact cables
  private dispatchQueue: QueuedDispatch[] = [];
  private queueHeartbeatAccum = 0;
  private queueCursor = 0;

  // Smoothed visual targets
  private targetNodeLoads = new Map<string, number>();
  private smoothedCoreLoad = 0;

  constructor() {
    this.connect();
  }

  public onTopologyChange(cb: (nodes: ServerNodeState[]) => void): () => void {
    this.topologyListeners.add(cb);
    return () => {
      this.topologyListeners.delete(cb);
    };
  }

  public setActiveVisualAgents(count: number) {
    this.activeVisualAgents = count;
  }

  public reconnectNow() {
    this.reconnectAttempts = 0;
    this.closeSocketOnly();
    this.connectionStatus = 'connecting';
    this.connect();
  }

  private closeSocketOnly() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private connect() {
    if (this.disposed) return;
    this.closeSocketOnly();

    try {
      const ws = new WebSocket(SWARM_WS_URL);
      this.ws = ws;

      ws.onopen = () => {
        if (this.disposed) {
          ws.close();
          return;
        }
        this.reconnectAttempts = 0;
        this.connectionStatus = 'live';
      };

      ws.onmessage = (event) => {
        if (this.disposed) return;
        try {
          const payload = JSON.parse(String(event.data)) as SwarmWsPayload;
          this.ingestPayload(payload);
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        if (this.disposed) return;
        this.connectionStatus = 'reconnecting';
      };

      ws.onclose = () => {
        if (this.disposed) return;
        this.ws = null;
        this.connectionStatus = 'reconnecting';
        this.scheduleReconnect();
      };
    } catch {
      this.connectionStatus = 'error';
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.disposed || this.reconnectTimer !== null) return;
    const delayMs = Math.min(8000, 900 * Math.pow(1.45, this.reconnectAttempts));
    this.reconnectAttempts++;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  private ingestPayload(data: SwarmWsPayload) {
    if (!data || !Array.isArray(data.instances)) return;

    const nowMs = performance.now();
    this.lastUpdateMs = Date.now();
    this.connectionStatus = 'live';

    const prevSeq = this.seq;
    this.seq = typeof data.seq === 'number' ? data.seq : this.seq;
    this.requests1m = typeof data.requests_1m === 'number' ? data.requests_1m : 0;
    this.requestsTotal =
      typeof data.requests_total === 'number' ? data.requests_total : this.requestsTotal;

    // 1. Update real instances & detect topology changes (exact count & order from router!)
    const rawInstances: SwarmInstancePayload[] = data.instances;
    const count = rawInstances.length;
    const nextSig = rawInstances.map((inst) => inst.url).join('|');
    const topologyChanged = nextSig !== this.topologySignature;

    if (topologyChanged) {
      this.topologySignature = nextSig;
      this.nodes = rawInstances.map((inst, index) => {
        const angle = (index / Math.max(1, count)) * Math.PI * 2 - Math.PI / 2;
        const online = inst.health === 'online';
        const prevHandled = this.perNodeTotalHandled.get(inst.url) ?? 0;
        const prevErrors = this.perNodeErrors.get(inst.url) ?? 0;
        const initialLoad = online
          ? this.computeInstantNodeLoad(inst.in_queue, inst.id_share_pct, 0)
          : 0;
        this.targetNodeLoads.set(inst.url, initialLoad);

        return {
          id: inst.url,
          code: formatNodeCode(inst.url, inst.name),
          name: inst.name || inst.url,
          health: inst.health || 'unknown',
          paused: Boolean(inst.paused),
          takesNewWork: Boolean(inst.takes_new_work),
          permanent: Boolean(inst.permanent),
          idSharePct: Number(inst.id_share_pct) || 0,
          inQueue: Number(inst.in_queue) || 0,
          angle,
          accentHex: NODE_ACCENTS[index % NODE_ACCENTS.length],
          online,
          load: initialLoad,
          rps: 0,
          workItems1m: 0,
          totalHandled: prevHandled,
          errorCount: prevErrors,
          status: computeRealNodeStatus(
            online,
            Boolean(inst.paused),
            Boolean(inst.takes_new_work),
            initialLoad
          ),
        };
      });

      this.topologyListeners.forEach((cb) => cb(this.nodes));
    } else {
      for (let i = 0; i < count; i++) {
        const inst = rawInstances[i];
        const node = this.nodes[i];
        if (!node) continue;
        node.name = inst.name || inst.url;
        node.health = inst.health || 'unknown';
        node.paused = Boolean(inst.paused);
        node.takesNewWork = Boolean(inst.takes_new_work);
        node.permanent = Boolean(inst.permanent);
        node.idSharePct = Number(inst.id_share_pct) || 0;
        node.inQueue = Number(inst.in_queue) || 0;
        node.online = inst.health === 'online';
        // Recompute status on every frame, not just on topology changes, so a node that
        // goes down/paused between topology updates is reflected immediately.
        if (!node.online) {
          this.targetNodeLoads.set(node.id, 0);
        }
        node.status = computeRealNodeStatus(
          node.online,
          node.paused,
          node.takesNewWork,
          node.load
        );
      }
    }

    // 2. Process REAL incoming routing events
    const isInitialSnapshot = prevSeq === 0 && this.lastSeenEventSeq === 0;
    const incomingEvents: SwarmEventPayload[] = Array.isArray(data.events)
      ? data.events
      : [];

    let newBurstUnits = 0;
    let sawFrontPriority = false;

    // Sort ascending by seq so logs & counters advance chronologically
    const sortedEvents =
      incomingEvents.length > 1
        ? [...incomingEvents].sort((a, b) => a.seq - b.seq)
        : incomingEvents;

    // Determine reference latest event timestamp from the server (avoids clock-skew issues!)
    const latestServerTs =
      sortedEvents.length > 0 ? sortedEvents[sortedEvents.length - 1].ts : 0;

    for (let i = 0; i < sortedEvents.length; i++) {
      const ev = sortedEvents[i];
      if (!ev || typeof ev.seq !== 'number') continue;
      if (ev.seq <= this.lastSeenEventSeq) continue;
      this.lastSeenEventSeq = ev.seq;

      const routes = ev.routes && typeof ev.routes === 'object' ? ev.routes : {};
      const routeEntries = Object.entries(routes);
      let totalUnits = 0;
      let primaryNodeId = 'none';
      let primaryCount = -1;

      for (const [nodeUrl, qtyRaw] of routeEntries) {
        const qty = Math.max(0, Number(qtyRaw) || 0);
        totalUnits += qty;
        if (qty > primaryCount) {
          primaryCount = qty;
          primaryNodeId = nodeUrl;
        }
        this.perNodeTotalHandled.set(
          nodeUrl,
          (this.perNodeTotalHandled.get(nodeUrl) ?? 0) + qty
        );
        if (ev.status >= 400) {
          this.perNodeErrors.set(nodeUrl, (this.perNodeErrors.get(nodeUrl) ?? 0) + 1);
        }
      }

      // Track recent events within ~60s of the server's clock
      const ageSec = latestServerTs > 0 ? Math.max(0, latestServerTs - ev.ts) : 0;
      if (!isInitialSnapshot || ageSec <= 65) {
        this.recentEvents.push({
          tsMs: nowMs - ageSec * 1000,
          totalUnits,
          routes,
          front: Boolean(ev.front),
        });
      }

      // Build concise real route summary string (e.g. "ND-04×1 ND-05×3 ND-08×5 +5")
      const formattedParts = routeEntries
        .slice(0, 4)
        .map(([url, qty]) => `${formatNodeCode(url, url)}×${qty}`);
      if (routeEntries.length > 4) {
        formattedParts.push(`+${routeEntries.length - 4}`);
      }
      const routeSummary =
        formattedParts.length > 0 ? formattedParts.join(' ') : 'NO ROUTE';

      const primaryNodeCode =
        primaryNodeId === 'none' ? 'NONE' : formatNodeCode(primaryNodeId, primaryNodeId);

      this.logs.unshift({
        id: `SEQ-${ev.seq}`,
        seq: ev.seq,
        timestamp: formatTimestamp(ev.ts),
        front: Boolean(ev.front),
        totalUnits,
        routeSummary,
        routes,
        primaryNodeId,
        primaryNodeCode,
        statusCode: ev.status ?? 200,
      });

      // Fire real 3D optical cable dispatches!
      // On initial 300-event snapshot, only animate the newest 4 events as a live welcome wave.
      const shouldAnimate =
        !isInitialSnapshot || i >= Math.max(0, sortedEvents.length - 4);

      if (shouldAnimate && !this.paused) {
        if (!isInitialSnapshot) {
          newBurstUnits += totalUnits;
          if (ev.front) sawFrontPriority = true;
        }
        let offsetMs = 0;
        for (const [nodeUrl, qtyRaw] of routeEntries) {
          const qty = Math.max(1, Number(qtyRaw) || 1);
          // Cap visual pulses per node per single event at 3 so bursts look dramatic & readable
          const pulsesForNode = Math.min(3, qty);
          const packetType: PacketType =
            ev.status >= 400
              ? 'auth'
              : ev.front
                ? 'compute'
                : qty >= 4
                  ? 'stream'
                  : 'api';

          for (let p = 0; p < pulsesForNode; p++) {
            this.dispatchQueue.push({
              releaseAt: nowMs + offsetMs,
              targetNodeId: nodeUrl,
              packetType,
              priority: ev.front || qty >= 4 ? 1 : 0,
            });
            offsetMs += 42;
          }
        }
      }
    }

    if (this.logs.length > 64) {
      this.logs.length = 64;
    }

    // Prune rolling 60-second event window
    const cutoff60s = nowMs - 60000;
    while (this.recentEvents.length > 0 && this.recentEvents[0].tsMs < cutoff60s) {
      this.recentEvents.shift();
    }

    // Compute real per-node 1-minute routed work items
    const work1mByNode = new Map<string, number>();
    for (let i = 0; i < this.recentEvents.length; i++) {
      const rec = this.recentEvents[i];
      for (const [url, qty] of Object.entries(rec.routes)) {
        work1mByNode.set(url, (work1mByNode.get(url) ?? 0) + (Number(qty) || 0));
      }
    }

    // Update real per-node target loads & counters
    let totalQueue = 0;
    let onlineCount = 0;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      const w1m = work1mByNode.get(n.id) ?? 0;
      n.workItems1m = w1m;
      n.rps = Math.round(w1m / 60 * 10) / 10; // real work units/sec over 1m window
      n.totalHandled = this.perNodeTotalHandled.get(n.id) ?? n.totalHandled;
      n.errorCount = this.perNodeErrors.get(n.id) ?? n.errorCount;

      if (n.online) {
        onlineCount++;
        totalQueue += n.inQueue;
        const load = this.computeInstantNodeLoad(n.inQueue, n.idSharePct, w1m);
        this.targetNodeLoads.set(n.id, load);
      } else {
        this.targetNodeLoads.set(n.id, 0);
      }
    }

    // 3. REAL AUTOMATIC SPIKE DETECTION (100% live data!)
    if (this.requests1m > 0) {
      // Slow-moving baseline adapts gently to normal cluster traffic
      this.baselineReq1m = this.baselineReq1m * 0.94 + this.requests1m * 0.06;
    }

    const avgQueuePerOnline = onlineCount > 0 ? totalQueue / onlineCount : 0;
    if (sawFrontPriority && newBurstUnits >= 8) {
      this.spikeUntilMs = Math.max(this.spikeUntilMs, nowMs + 4500);
      this.spikeReason = `Priority Front Burst (+${newBurstUnits} items)`;
    } else if (newBurstUnits >= 24) {
      this.spikeUntilMs = Math.max(this.spikeUntilMs, nowMs + 4500);
      this.spikeReason = `High Fan-Out Burst (+${newBurstUnits} items)`;
    } else if (avgQueuePerOnline >= 12) {
      this.spikeUntilMs = Math.max(this.spikeUntilMs, nowMs + 3500);
      this.spikeReason = `Queue Surge (${totalQueue} queued)`;
    } else if (
      this.requests1m >= 85 &&
      this.requests1m > this.baselineReq1m * 1.45
    ) {
      this.spikeUntilMs = Math.max(this.spikeUntilMs, nowMs + 4000);
      this.spikeReason = `Traffic Surge (${this.requests1m} req/m)`;
    }

    // Keep dispatch queue bounded so a huge catch-up burst doesn't backlog forever
    if (this.dispatchQueue.length > 72) {
      this.dispatchQueue.splice(0, this.dispatchQueue.length - 72);
    }
  }

  private computeInstantNodeLoad(
    inQueue: number,
    idSharePct: number,
    workItems1m: number
  ): number {
    // Grounded real utilization metric combining live queue pressure + live routed work + traffic share
    const queuePressure = Math.min(72, inQueue * 4.4);
    const workPressure = Math.min(34, (workItems1m / 60) * 14.0);
    const shareBase = Math.min(14, idSharePct * 0.75);
    const raw = queuePressure + workPressure + shareBase;
    if (inQueue === 0 && workItems1m === 0) {
      return Math.min(18, Math.max(4, Math.round(shareBase)));
    }
    return Math.min(99, Math.max(6, Math.round(raw)));
  }

  public step(dt: number): DispatchedPacketEvent[] {
    const clampedDt = Math.min(dt, 0.1);
    const nowMs = performance.now();
    const events: DispatchedPacketEvent[] = [];

    if (!this.paused) {
      // 1. Release real staggered routing events onto their exact target fiber-optic cables!
      let released = 0;
      let inspected = 0;
      const maxPerFrame = 5;
      // Items addressed to offline nodes are dropped without being emitted, so bound the
      // number inspected per frame too: otherwise a burst aimed at a downed node would
      // drain the entire queue in one frame.
      const maxInspectedPerFrame = 24;
      while (
        this.dispatchQueue.length > 0 &&
        this.dispatchQueue[0].releaseAt <= nowMs &&
        released < maxPerFrame &&
        inspected < maxInspectedPerFrame
      ) {
        const item = this.dispatchQueue.shift()!;
        inspected++;
        const targetIdx = this.nodes.findIndex((n) => n.id === item.targetNodeId);
        if (targetIdx !== -1 && this.nodes[targetIdx].online) {
          events.push({
            id: `LIVE-${nowMs}-${released}`,
            targetNodeIndex: targetIdx,
            packetType: item.packetType,
            priority: item.priority,
            isReroute: false,
          });
          released++;
        }
      }

      // 2. While real queued work is actively sitting in online nodes (inQueue > 0),
      //    pulse subtle real processing beats down ONLY the nodes that have active queue > 0!
      const totalQueue = this.nodes.reduce(
        (acc, n) => acc + (n.online ? n.inQueue : 0),
        0
      );
      if (totalQueue > 0 && this.nodes.length > 0) {
        const queueBeatRate = Math.min(6.0, 0.4 + totalQueue * 0.055);
        this.queueHeartbeatAccum += clampedDt * queueBeatRate;
        if (this.queueHeartbeatAccum >= 1) {
          this.queueHeartbeatAccum -= 1;
          for (let tries = 0; tries < this.nodes.length; tries++) {
            const idx = (this.queueCursor + tries) % this.nodes.length;
            const n = this.nodes[idx];
            if (n.online && n.inQueue > 0) {
              this.queueCursor = (idx + 1) % this.nodes.length;
              events.push({
                id: `Q-${nowMs}-${idx}`,
                targetNodeIndex: idx,
                packetType: n.inQueue >= 12 ? 'compute' : 'api',
                priority: n.inQueue >= 14 ? 1 : 0,
                isReroute: false,
              });
              break;
            }
          }
        }
      }
    }

    // 3. Smoothly damp visual node load bars & statuses toward real live telemetry
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      const target = this.targetNodeLoads.get(n.id) ?? 0;
      n.load += (target - n.load) * Math.min(1, clampedDt * 4.5);
      if (!n.online && n.load < 0.4) n.load = 0;
      n.status = computeRealNodeStatus(n.online, n.paused, n.takesNewWork, n.load);
    }

    // Smooth core load
    const onlineNodes = this.nodes.filter((n) => n.online);
    const totalQueue = onlineNodes.reduce((s, n) => s + n.inQueue, 0);
    const avgOnlineLoad =
      onlineNodes.length > 0
        ? onlineNodes.reduce((s, n) => s + n.load, 0) / onlineNodes.length
        : 0;
    const reqPressure = Math.min(45, (this.requests1m / 120) * 45);
    const queuePressure = Math.min(45, (totalQueue / Math.max(1, onlineNodes.length * 14)) * 45);
    const targetCoreLoad =
      onlineNodes.length === 0
        ? 0
        : Math.min(99, Math.round(avgOnlineLoad * 0.55 + reqPressure * 0.5 + queuePressure * 0.45));

    this.smoothedCoreLoad +=
      (targetCoreLoad - this.smoothedCoreLoad) * Math.min(1, clampedDt * 3.8);

    return events;
  }

  public getSummary(): RouterSummary {
    const nowMs = performance.now();
    const onlineNodes = this.nodes.filter((n) => n.online);
    const takingWorkNodes = this.nodes.filter((n) => n.online && n.takesNewWork && !n.paused);
    const totalInQueue = onlineNodes.reduce((sum, n) => sum + n.inQueue, 0);
    const workItems1m = this.nodes.reduce((sum, n) => sum + n.workItems1m, 0);
    const spikeActive = nowMs < this.spikeUntilMs;

    // Live requests-per-second equivalent (used by hardware buzzer cadence!)
    const liveRps = Math.round(((this.requests1m / 60) + (workItems1m / 60) * 0.35) * 10) / 10;

    return {
      seq: this.seq,
      requests1m: this.requests1m,
      requestsTotal: this.requestsTotal,
      totalInQueue,
      workItems1m,
      liveRps,
      activeAgents: this.activeVisualAgents,
      onlineNodes: onlineNodes.length,
      takingWorkNodes: takingWorkNodes.length,
      totalNodes: this.nodes.length,
      coreLoad: Math.round(this.smoothedCoreLoad),
      spikeActive,
      spikeReason: spikeActive ? this.spikeReason : null,
      connectionStatus: this.connectionStatus,
      endpointUrl: SWARM_WS_URL,
      lastUpdateMs: this.lastUpdateMs,
    };
  }

  public dispose() {
    this.disposed = true;
    this.closeSocketOnly();
    this.topologyListeners.clear();
  }
}
