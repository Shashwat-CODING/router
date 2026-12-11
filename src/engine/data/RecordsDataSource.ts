import { OfficeRecord, OfficeRecordKind } from '../../types/router';

/**
 * The seam between the Main Office and whatever actually stores the records.
 *
 * Today {@link DummyRecordsDataSource} serves deterministic in-memory rows.
 * When a real endpoint is available, swap it in without touching the cache,
 * the database layer or the UI:
 *
 * ```ts
 * const source = new HttpRecordsDataSource('https://api.example.com');
 * const db = new DatabaseLayer({ source });
 * ```
 */
export interface RecordsDataSource {
  /** Fetch one record by id, or null when no such record exists. */
  getById(id: string): Promise<OfficeRecord | null>;
  /** List records for the browser table (newest/most relevant first). */
  list(limit?: number): Promise<OfficeRecord[]>;
}

/** Deterministic pseudo-random generator so the dummy data is identical on every run. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    // xorshift32
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0xffffffff;
  };
}

const OWNERS = [
  'billing-platform',
  'fulfilment-ops',
  'network-edge',
  'identity-core',
  'revenue-assurance',
  'field-support',
];

const REGIONS = ['ap-south-1', 'eu-central-1', 'us-east-1', 'ap-southeast-2'];

const TAG_POOL = ['priority', 'retained', 'audited', 'gdpr', 'legacy', 'bulk', 'reconciled'];

const CUSTOMER_NAMES = [
  'Sundar Textiles Pvt Ltd',
  'Kouzu Media Labs',
  'Northwind Logistics',
  'Meridian Health Group',
  'Arcadia Fintech',
  'Basalt Energy',
  'Palewood Retail',
  'Trillium Analytics',
  'Harbourline Shipping',
  'Verdant Agro Exports',
];

const DEVICE_MODELS = [
  'MX204 line card',
  'QFX5120-48Y',
  'EX4400-24T',
  'SRX1500 cluster node',
];

/** Fixed reference instant so ids, timestamps and sizes never change between runs. */
const SEED_EPOCH_MS = Date.UTC(2026, 10, 2, 9, 15, 0);

/**
 * Builds the ~40 deterministic dummy records. No Math.random and no clock reads,
 * so tests and snapshots are stable.
 */
function buildDummyRecords(): OfficeRecord[] {
  const rand = seededRandom(0x5eed1234);
  const out: OfficeRecord[] = [];

  const push = (
    id: string,
    kind: OfficeRecordKind,
    title: string,
    payload: Record<string, string | number>
  ) => {
    const createdOffsetMin = Math.floor(rand() * 60 * 24 * 240) + 90;
    const updatedOffsetMin = Math.floor(rand() * createdOffsetMin * 0.6);
    const tagCount = 1 + Math.floor(rand() * 3);
    const tags: string[] = [];
    for (let t = 0; t < tagCount; t++) {
      const tag = TAG_POOL[Math.floor(rand() * TAG_POOL.length)];
      if (!tags.includes(tag)) tags.push(tag);
    }
    out.push({
      id,
      kind,
      title,
      owner: OWNERS[Math.floor(rand() * OWNERS.length)],
      region: REGIONS[Math.floor(rand() * REGIONS.length)],
      createdAt: new Date(SEED_EPOCH_MS - createdOffsetMin * 60_000).toISOString(),
      updatedAt: new Date(SEED_EPOCH_MS - updatedOffsetMin * 60_000).toISOString(),
      version: 1 + Math.floor(rand() * 17),
      sizeBytes: 480 + Math.floor(rand() * 7400),
      tags,
      payload,
    });
  };

  // 12 customers: CUS-1001..CUS-1012
  for (let i = 0; i < 12; i++) {
    const name = CUSTOMER_NAMES[i % CUSTOMER_NAMES.length];
    push(`CUS-${1001 + i}`, 'customer', name, {
      accountTier: ['enterprise', 'growth', 'starter'][Math.floor(rand() * 3)],
      contactEmail: `ops${i + 1}@${name.split(' ')[0].toLowerCase()}.example`,
      openTickets: Math.floor(rand() * 9),
      mrrUsd: 480 + Math.floor(rand() * 18_400),
      contractRef: `MSA-${2023 + (i % 3)}-${4100 + i * 7}`,
    });
  }

  // 14 orders: ORD-20401..ORD-20414
  for (let i = 0; i < 14; i++) {
    push(`ORD-${20401 + i}`, 'order', `Purchase order ${20401 + i}`, {
      customerId: `CUS-${1001 + (i % 12)}`,
      status: ['fulfilled', 'in-transit', 'picking', 'cancelled'][Math.floor(rand() * 4)],
      lineItems: 1 + Math.floor(rand() * 23),
      totalUsd: Number((124.5 + rand() * 48_600).toFixed(2)),
      warehouse: ['BLR-02', 'FRA-01', 'IAD-04'][Math.floor(rand() * 3)],
    });
  }

  // 8 devices: DEV-0041..DEV-0048
  for (let i = 0; i < 8; i++) {
    push(`DEV-${String(41 + i).padStart(4, '0')}`, 'device', DEVICE_MODELS[i % DEVICE_MODELS.length], {
      serial: `JN${305_118 + i * 1373}`,
      firmware: `21.4R3-S${3 + (i % 5)}`,
      mgmtIp: `10.52.${8 + i}.${11 + i * 3}`,
      rackUnit: `R${2 + (i % 6)}-U${12 + i}`,
      lastAuditDays: Math.floor(rand() * 180),
    });
  }

  // 8 invoices: INV-77801..INV-77808
  for (let i = 0; i < 8; i++) {
    push(`INV-${77801 + i}`, 'invoice', `Invoice ${77801 + i}`, {
      customerId: `CUS-${1001 + (i % 12)}`,
      status: ['paid', 'open', 'overdue'][Math.floor(rand() * 3)],
      amountUsd: Number((910.25 + rand() * 63_400).toFixed(2)),
      currency: 'USD',
      dueInDays: Math.floor(rand() * 45) - 10,
    });
  }

  return out;
}

/**
 * In-memory dummy implementation. Stands in for the real records endpoint the user
 * will supply later; the ids, IPs, firmware strings and timestamps are plausible
 * rather than round numbers so the UI reads like production data.
 */
export class DummyRecordsDataSource implements RecordsDataSource {
  /** Marker the UI uses to label the data as dummy. */
  public readonly isDummy = true;

  private readonly records: Map<string, OfficeRecord>;

  constructor(records: OfficeRecord[] = buildDummyRecords()) {
    this.records = new Map(records.map((r) => [r.id, r]));
  }

  /** Every id in the store, useful for the office's simulated background traffic. */
  public get ids(): string[] {
    return [...this.records.keys()];
  }

  public async getById(id: string): Promise<OfficeRecord | null> {
    const found = this.records.get(id.trim().toUpperCase());
    return found ? { ...found, tags: [...found.tags], payload: { ...found.payload } } : null;
  }

  public async list(limit = 50): Promise<OfficeRecord[]> {
    return [...this.records.values()]
      .slice(0, Math.max(0, limit))
      .map((r) => ({ ...r, tags: [...r.tags], payload: { ...r.payload } }));
  }
}

/**
 * REST implementation, ready for the endpoint the user will provide.
 *
 * Not wired up by default. To activate it, build the office with
 * `new DatabaseLayer({ source: new HttpRecordsDataSource(import.meta.env.VITE_RECORDS_API_URL) })`
 * in src/App.tsx. It expects `GET {baseUrl}/records/:id` -> OfficeRecord JSON (404 when absent)
 * and `GET {baseUrl}/records?limit=n` -> OfficeRecord[].
 */
export class HttpRecordsDataSource implements RecordsDataSource {
  public readonly isDummy = false;

  constructor(private readonly baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  public async getById(id: string): Promise<OfficeRecord | null> {
    const res = await fetch(`${this.baseUrl}/records/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Records endpoint returned HTTP ${res.status}`);
    return (await res.json()) as OfficeRecord;
  }

  public async list(limit = 50): Promise<OfficeRecord[]> {
    const res = await fetch(`${this.baseUrl}/records?limit=${limit}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Records endpoint returned HTTP ${res.status}`);
    const body = (await res.json()) as unknown;
    return Array.isArray(body) ? (body as OfficeRecord[]) : [];
  }
}
