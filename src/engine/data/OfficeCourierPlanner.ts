/**
 * OFFICE COURIER PLANNER — pure assignment logic (no three.js, no DOM, no timers).
 *
 * Every lookup the Main Office performs becomes a physical errand on the office floor:
 *
 *   HIT          -> a cache clerk walks to the CACHE shelf bay, pulls the binder, returns.
 *   MISS_DB_HIT  -> a runner leaves the office, crosses the hall, goes down the north
 *                   hallway into the DB vault, pulls the record and files it on the shelf.
 *   NOT_FOUND    -> the same vault run, but the runner comes back empty with a red marker.
 *
 * The planner only decides WHO does WHAT. Walking, posing and timing live in the 3D rig
 * (src/scene/mainOffice.ts), and the geometry lives in src/scene/mainOfficeLayout.ts.
 * Keeping it pure means the assignment rules are unit-testable without a WebGL context.
 */

import { LookupResult, OfficeRecord } from '../../types/router';

/** What kind of errand a walker is on. */
export type CourierTaskKind = 'cache-fetch' | 'vault-run';

/** The outcome the walker is carrying back, which drives the folder colour in 3D. */
export type CourierOutcome = 'HIT' | 'MISS_DB_HIT' | 'NOT_FOUND';

export interface CourierTask {
  /** Monotonic task id, unique for the lifetime of the planner. */
  id: number;
  /** Which walker in the pool of that kind is handling it. */
  courierIdx: number;
  kind: CourierTaskKind;
  outcome: CourierOutcome;
  /** The record being fetched or filed. */
  recordId: string;
  /** Which desk the walker sets off from. */
  deskIdx: number;
  /** Cache shelf slot involved, or null when the record was never cached. */
  shelfSlot: number | null;
}

export interface OfficeCourierPlannerOptions {
  /** Runners available for vault errands (default 4). */
  couriers?: number;
  /** Cache clerks available for shelf errands (default 2). */
  clerks?: number;
  /** Desks the walkers are dispatched from (default 12, matching DESK_POSITIONS). */
  desks?: number;
  /** How many pending errands to hold when every walker is busy (default 8). */
  queueLimit?: number;
  /** Shelf slots in the 3D cache bay (default 64, matching CACHE_SHELF_SLOTS). */
  shelfSlots?: number;
}

interface PendingErrand {
  kind: CourierTaskKind;
  outcome: CourierOutcome;
  recordId: string;
}

/**
 * Stable hash of a record id onto a cache shelf slot, so the same record always lands in
 * the same physical place on the shelf (a clerk can "remember" where it lives).
 */
export function shelfSlotForId(recordId: string, slots = 64): number {
  let h = 2166136261;
  for (let i = 0; i < recordId.length; i++) {
    h ^= recordId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % slots;
}

export class OfficeCourierPlanner {
  private readonly courierCount: number;
  private readonly clerkCount: number;
  private readonly deskCount: number;
  private readonly queueLimit: number;
  private readonly shelfSlots: number;

  /** Busy flags per walker, indexed per kind. */
  private readonly clerkBusy: boolean[];
  private readonly courierBusy: boolean[];

  /** taskId -> which walker to free on completion. */
  private readonly active = new Map<number, { kind: CourierTaskKind; idx: number }>();

  /** Errands waiting for a free walker (bounded, oldest dropped first). */
  private readonly queue: PendingErrand[] = [];

  private nextTaskId = 1;
  /** Round-robin cursors so errands spread over the pool instead of always using #0. */
  private clerkCursor = 0;
  private courierCursor = 0;
  private deskCursor = 0;
  /** Errands dropped because the queue was full (surfaced for diagnostics). */
  private droppedCount = 0;

  constructor(opts: OfficeCourierPlannerOptions = {}) {
    this.courierCount = Math.max(1, opts.couriers ?? 4);
    this.clerkCount = Math.max(1, opts.clerks ?? 2);
    this.deskCount = Math.max(1, opts.desks ?? 12);
    this.queueLimit = Math.max(1, opts.queueLimit ?? 8);
    this.shelfSlots = Math.max(1, opts.shelfSlots ?? 64);
    this.clerkBusy = new Array(this.clerkCount).fill(false);
    this.courierBusy = new Array(this.courierCount).fill(false);
  }

  /** Stable shelf slot for a record id. */
  public shelfSlotFor(recordId: string): number {
    return shelfSlotForId(recordId, this.shelfSlots);
  }

  /**
   * Turn a completed lookup into an errand. Returns the task when a walker was free, or
   * null when it was queued (or dropped because the queue was full).
   */
  public onLookup(result: LookupResult<OfficeRecord>, recordId: string): CourierTask | null {
    const kind: CourierTaskKind = result.status === 'HIT' ? 'cache-fetch' : 'vault-run';
    return this.dispatch({ kind, outcome: result.status, recordId });
  }

  private dispatch(errand: PendingErrand): CourierTask | null {
    const busy = errand.kind === 'cache-fetch' ? this.clerkBusy : this.courierBusy;
    const idx = this.takeIdleWalker(errand.kind);
    if (idx < 0) {
      this.enqueue(errand);
      return null;
    }
    busy[idx] = true;

    const task: CourierTask = {
      id: this.nextTaskId++,
      courierIdx: idx,
      kind: errand.kind,
      outcome: errand.outcome,
      recordId: errand.recordId,
      deskIdx: this.deskCursor % this.deskCount,
      // A NOT_FOUND record is never filed, so it has no shelf slot.
      shelfSlot: errand.outcome === 'NOT_FOUND' ? null : this.shelfSlotFor(errand.recordId),
    };
    this.deskCursor = (this.deskCursor + 1) % this.deskCount;
    this.active.set(task.id, { kind: errand.kind, idx });
    return task;
  }

  /** Round-robin search for an idle walker of that kind; -1 when all are busy. */
  private takeIdleWalker(kind: CourierTaskKind): number {
    const busy = kind === 'cache-fetch' ? this.clerkBusy : this.courierBusy;
    const cursor = kind === 'cache-fetch' ? this.clerkCursor : this.courierCursor;
    for (let step = 0; step < busy.length; step++) {
      const idx = (cursor + step) % busy.length;
      if (!busy[idx]) {
        if (kind === 'cache-fetch') {
          this.clerkCursor = (idx + 1) % busy.length;
        } else {
          this.courierCursor = (idx + 1) % busy.length;
        }
        return idx;
      }
    }
    return -1;
  }

  /** Bounded queue: when it is full the oldest errand is dropped, never the newest. */
  private enqueue(errand: PendingErrand) {
    if (this.queue.length >= this.queueLimit) {
      this.queue.shift();
      this.droppedCount++;
    }
    this.queue.push(errand);
  }

  /**
   * Mark an errand finished. Frees its walker and immediately starts the next queued
   * errand that walker can take. Returns the newly started task, if any.
   */
  public complete(taskId: number): CourierTask | null {
    const rec = this.active.get(taskId);
    if (!rec) return null;
    this.active.delete(taskId);
    const busy = rec.kind === 'cache-fetch' ? this.clerkBusy : this.courierBusy;
    busy[rec.idx] = false;

    const nextIdx = this.queue.findIndex((e) => e.kind === rec.kind);
    if (nextIdx < 0) return null;
    const [next] = this.queue.splice(nextIdx, 1);
    return this.dispatch(next);
  }

  /** How many walkers of each kind are currently out on an errand. */
  public stats(): {
    clerksBusy: number;
    couriersBusy: number;
    clerkCount: number;
    courierCount: number;
    queued: number;
    dropped: number;
    active: number;
  } {
    return {
      clerksBusy: this.clerkBusy.filter(Boolean).length,
      couriersBusy: this.courierBusy.filter(Boolean).length,
      clerkCount: this.clerkCount,
      courierCount: this.courierCount,
      queued: this.queue.length,
      dropped: this.droppedCount,
      active: this.active.size,
    };
  }

  /** Drop every pending errand and free all walkers (used on dispose). */
  public reset() {
    this.queue.length = 0;
    this.active.clear();
    this.clerkBusy.fill(false);
    this.courierBusy.fill(false);
  }
}
