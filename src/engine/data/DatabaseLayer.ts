import { DatabaseStats, OfficeRecord } from '../../types/router';
import { RecordsDataSource } from './RecordsDataSource';

/** Options for {@link DatabaseLayer}. */
export interface DatabaseLayerOptions {
  /** Where the records actually live (dummy store today, HTTP endpoint later). */
  source: RecordsDataSource;
  /** Simulated round-trip to the vault in ms; 0 disables the delay entirely (tests). */
  latencyMs?: number;
  /** Clock injection for deterministic latency accounting in tests. */
  now?: () => number;
}

/**
 * The records vault downstairs: slower than the cache, authoritative, and the only
 * place a clerk goes when the shelf upstairs comes up empty.
 */
export class DatabaseLayer {
  private readonly source: RecordsDataSource;
  private readonly latencyMs: number;
  private readonly now: () => number;

  private reads = 0;
  private found = 0;
  private notFound = 0;
  private errors = 0;
  private totalLatencyMs = 0;

  constructor(options: DatabaseLayerOptions) {
    this.source = options.source;
    this.latencyMs = Math.max(0, options.latencyMs ?? 0);
    this.now = options.now ?? (() => Date.now());
  }

  /** The underlying data source, so the UI can list records and show whether they are dummy. */
  public get dataSource(): RecordsDataSource {
    return this.source;
  }

  /**
   * Authoritative read. Returns null when the vault has no such record.
   * Errors from the data source are counted and re-thrown for the caller to report.
   */
  public async get(id: string): Promise<OfficeRecord | null> {
    const startedAt = this.now();
    this.reads += 1;
    if (this.latencyMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, this.latencyMs));
    }
    try {
      const record = await this.source.getById(id);
      if (record) {
        this.found += 1;
      } else {
        this.notFound += 1;
      }
      this.totalLatencyMs += Math.max(0, this.now() - startedAt);
      return record;
    } catch (err) {
      this.errors += 1;
      this.totalLatencyMs += Math.max(0, this.now() - startedAt);
      throw err;
    }
  }

  /** Browse the vault (used by the records table in the Database tab). */
  public async list(limit = 50): Promise<OfficeRecord[]> {
    return this.source.list(limit);
  }

  /** Aggregate counters for the UI. */
  public stats(): DatabaseStats {
    return {
      reads: this.reads,
      found: this.found,
      notFound: this.notFound,
      errors: this.errors,
      avgLatencyMs:
        this.reads === 0 ? 0 : Number((this.totalLatencyMs / this.reads).toFixed(1)),
    };
  }
}
