import { RouterDeviceProfile, RouterInterfaceInfo } from '../../types/router';

/**
 * The seam for router *device* information (chassis, firmware, interfaces).
 *
 * The live swarm traffic in src/engine/RouterSimulation.ts is already real data from
 * wss://swarm.kouzu.in/ws/swarm and is NOT touched by this interface. Only the device
 * profile below is dummy until an endpoint is supplied; then implement this interface
 * (e.g. HttpRouterInfoSource calling GET {baseUrl}/router/profile) and pass it to
 * `new MainOffice({ routerInfo: ... })` in src/App.tsx. Nothing else has to change.
 */
export interface RouterInfoSource {
  /** Current device profile snapshot. */
  getProfile(): Promise<RouterDeviceProfile>;
}

const BASE_INTERFACES: RouterInterfaceInfo[] = [
  { name: 'xe-0/0/0', speedMbps: 10_000, rxMbps: 2841.6, txMbps: 1973.4, up: true },
  { name: 'xe-0/0/1', speedMbps: 10_000, rxMbps: 1662.9, txMbps: 2410.8, up: true },
  { name: 'ge-0/0/4', speedMbps: 1000, rxMbps: 184.2, txMbps: 96.7, up: true },
  { name: 'ge-0/0/5', speedMbps: 1000, rxMbps: 0, txMbps: 0, up: false },
  { name: 'em0 (mgmt)', speedMbps: 1000, rxMbps: 3.4, txMbps: 2.1, up: true },
];

/**
 * Dummy device profile with plausible values that drift slightly on every call,
 * so the panel looks live without pretending to be a real endpoint.
 */
export class DummyRouterInfoSource implements RouterInfoSource {
  /** Marker the UI uses to badge the card as dummy data. */
  public readonly isDummy = true;

  private tick = 0;
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  public async getProfile(): Promise<RouterDeviceProfile> {
    this.tick += 1;
    const t = this.tick;
    const wobble = (amp: number, phase: number) => Math.sin(t * 0.17 + phase) * amp;

    return {
      id: 'RTR-EDGE-01',
      model: 'MX204 (4x100GE + 8x10GE)',
      vendor: 'Juniper Networks',
      firmware: 'Junos 21.4R3-S5.4',
      serial: 'JN12F4K7AQB9',
      mgmtIp: '10.52.0.4',
      wanIp: '103.21.244.37',
      uptimeSec: 4_192_544 + t * 3,
      cpuPct: Number(Math.min(96, Math.max(6, 27 + wobble(9, 0.4))).toFixed(1)),
      memPct: Number(Math.min(97, Math.max(10, 61 + wobble(4, 1.9))).toFixed(1)),
      tempC: Number((41.8 + wobble(2.4, 0.9)).toFixed(1)),
      interfaces: BASE_INTERFACES.map((iface, i) => ({
        ...iface,
        rxMbps: iface.up ? Number(Math.max(0, iface.rxMbps + wobble(iface.rxMbps * 0.08, i)).toFixed(1)) : 0,
        txMbps: iface.up ? Number(Math.max(0, iface.txMbps + wobble(iface.txMbps * 0.08, i + 2)).toFixed(1)) : 0,
      })),
      connectedClients: 318 + Math.round(wobble(26, 1.2)),
      lastSeenAt: new Date(this.now()).toISOString(),
    };
  }
}
