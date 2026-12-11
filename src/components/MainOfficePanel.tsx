import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LookupResult,
  OfficeRecord,
  RouterSummary,
  ServerNodeState,
} from '../types/router';
import { OfficeSnapshot } from '../engine/data/MainOffice';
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
import { CloseFill } from './ui/filled-icons';
import { ScrollArea } from './ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { Tabs, TabsList, TabsPanel, TabsTab } from './ui/tabs';

interface MainOfficePanelProps {
  open: boolean;
  snapshot: OfficeSnapshot;
  records: OfficeRecord[];
  nodes: ServerNodeState[];
  summary: RouterSummary;
  onLookup: (id: string) => Promise<LookupResult<OfficeRecord> | null>;
  onRefreshRouterProfile: () => void;
  onClose: () => void;
}

const LABEL = 'text-[11px] font-medium uppercase tracking-wider text-muted-foreground';
const NUM = 'font-mono tabular-nums';

function formatClock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(
    d.getSeconds()
  ).padStart(2, '0')}`;
}

function formatUptime(sec: number): string {
  const days = Math.floor(sec / 86_400);
  const hours = Math.floor((sec % 86_400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  return `${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
}

function KpiTile({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5">
      <div className={LABEL}>{label}</div>
      <div className={`mt-1 truncate text-xl font-semibold ${NUM} ${accent ?? 'text-foreground'}`}>
        {value}
      </div>
      {hint && <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function StatusBadge({ status }: { status: LookupResult<unknown>['status'] }) {
  if (status === 'HIT') {
    return (
      <Badge variant="success" size="sm">
        CACHE HIT
      </Badge>
    );
  }
  if (status === 'MISS_DB_HIT') {
    return (
      <Badge variant="warning" size="sm">
        DB FALLBACK
      </Badge>
    );
  }
  return (
    <Badge variant="error" size="sm">
      NOT FOUND
    </Badge>
  );
}

/**
 * The Main Office dispatch desk: one console coordinating the cache layer, the database
 * layer and the router section. Every lookup travels CACHE -> DB -> FILED or NOT FOUND.
 */
export function MainOfficePanel({
  open,
  snapshot,
  records,
  nodes,
  summary,
  onLookup,
  onRefreshRouterProfile,
  onClose,
}: MainOfficePanelProps) {
  const [tab, setTab] = useState('cache');
  const [query, setQuery] = useState('CUS-1001');
  const [result, setResult] = useState<LookupResult<OfficeRecord> | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const { cacheStats, dbStats, cacheEntries, activity, staff, routerProfile } = snapshot;

  const runLookup = useCallback(
    async (id: string) => {
      const trimmed = id.trim();
      if (!trimmed) return;
      setBusy(true);
      try {
        const next = await onLookup(trimmed);
        setResult(next);
      } finally {
        setBusy(false);
      }
    },
    [onLookup]
  );

  useEffect(() => {
    if (open && tab === 'database') {
      inputRef.current?.focus();
    }
  }, [open, tab]);

  // Refresh the dummy device profile whenever the Router tab is opened.
  useEffect(() => {
    if (open && tab === 'router') {
      onRefreshRouterProfile();
    }
  }, [open, tab, onRefreshRouterProfile]);

  const onlineNodes = useMemo(() => nodes.filter((n) => n.online).length, [nodes]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup
        data-hand-ui="true"
        className="max-h-[92vh] w-full max-w-5xl border-white/12 bg-[#0B1220]/[0.92]"
      >
        <DialogHeader>
          <div className="flex min-w-0 flex-col gap-0.5">
            <DialogTitle className="flex items-center gap-2">
              <span>Main Office</span>
              <Badge variant="outline" size="sm" className="font-mono">
                DISPATCH DESK
              </Badge>
            </DialogTitle>
            <p className="text-[11px] text-muted-foreground">
              Cache layer, records vault and router section — every read goes cache → database →
              not found.
            </p>
          </div>
          <DialogClose
            render={
              <Button variant="ghost" size="icon" aria-label="Close Main Office">
                <CloseFill className="size-4" />
              </Button>
            }
          />
        </DialogHeader>

        {/* Office status strip */}
        <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-white/10 bg-white/[0.02] px-4 py-3 sm:grid-cols-4 sm:px-6">
          <KpiTile
            label="Staff on duty"
            value={String(staff.length)}
            hint={`${staff.filter((s) => s.state !== 'idle').length} active`}
          />
          <KpiTile
            label="Cache hit rate"
            value={`${cacheStats.hitRatePct.toFixed(1)}%`}
            hint={`${cacheStats.hits} hits / ${cacheStats.misses} misses`}
            accent="text-cyan-300"
          />
          <KpiTile
            label="DB reads"
            value={String(dbStats.reads)}
            hint={`avg ${dbStats.avgLatencyMs.toFixed(1)} ms`}
            accent="text-violet-300"
          />
          <KpiTile
            label="Not found"
            value={String(snapshot.notFoundCount)}
            hint="missing in both layers"
            accent={snapshot.notFoundCount > 0 ? 'text-rose-300' : undefined}
          />
        </div>

        <DialogPanel className="px-0 py-0">
          <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
            <div className="px-4 pt-3 sm:px-6">
              <TabsList variant="underline" className="w-full justify-start">
                <TabsTab value="cache">Cache</TabsTab>
                <TabsTab value="database">Database</TabsTab>
                <TabsTab value="router">Router</TabsTab>
              </TabsList>
            </div>

            {/* ---------------------------------------------------------------- Cache */}
            <TabsPanel value="cache" className="px-4 py-4 sm:px-6">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <KpiTile
                  label="Entries"
                  value={`${cacheStats.entries}/${cacheStats.capacity}`}
                  accent="text-cyan-300"
                />
                <KpiTile label="Hit rate" value={`${cacheStats.hitRatePct.toFixed(1)}%`} />
                <KpiTile label="Evictions" value={String(cacheStats.evictions)} hint="LRU, at capacity" />
                <KpiTile label="Expirations" value={String(cacheStats.expirations)} hint="TTL elapsed" />
              </div>

              <div className="mt-4 overflow-x-auto rounded-lg border border-white/10">
                <Table className="min-w-[560px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Key</TableHead>
                      <TableHead>Title</TableHead>
                      <TableHead className="text-right">Hits</TableHead>
                      <TableHead className="text-right">Size</TableHead>
                      <TableHead className="text-right">TTL left</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {cacheEntries.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground">
                          Cache is empty — run a lookup in the Database tab.
                        </TableCell>
                      </TableRow>
                    )}
                    {cacheEntries.map((entry) => {
                      const ttlLeft = Math.max(0, entry.expiresAt - Date.now());
                      return (
                        <TableRow key={entry.key}>
                          <TableCell className={`${NUM} text-cyan-300`}>{entry.key}</TableCell>
                          <TableCell className="max-w-[220px] truncate">{entry.value.title}</TableCell>
                          <TableCell className={`${NUM} text-right`}>{entry.hits}</TableCell>
                          <TableCell className={`${NUM} text-right text-muted-foreground`}>
                            {entry.sizeBytes} B
                          </TableCell>
                          <TableCell className={`${NUM} text-right`}>
                            {(ttlLeft / 1000).toFixed(1)}s
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </TabsPanel>

            {/* ------------------------------------------------------------- Database */}
            <TabsPanel value="database" className="px-4 py-4 sm:px-6">
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[200px] flex-1">
                  <label className={LABEL} htmlFor="office-lookup">
                    Record lookup
                  </label>
                  <input
                    id="office-lookup"
                    ref={inputRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void runLookup(query);
                    }}
                    placeholder="CUS-1001"
                    className={`mt-1 h-9 w-full rounded-lg border border-white/12 bg-black/35 px-3 text-[13px] ${NUM} text-foreground outline-none placeholder:text-muted-foreground focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/30`}
                  />
                </div>
                <Button size="sm" onClick={() => void runLookup(query)} disabled={busy}>
                  {busy ? 'Looking up…' : 'Lookup'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void runLookup('XYZ-0000')}
                  disabled={busy}
                >
                  Try missing id
                </Button>
              </div>

              {result && (
                <div
                  className="mt-3 rounded-lg border border-white/12 bg-white/[0.04] p-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 motion-safe:duration-150"
                  role="status"
                  aria-live="polite"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={result.status} />
                    <span className={`${NUM} text-[13px] text-foreground`}>
                      {result.status === 'NOT_FOUND' ? result.id : result.record.id}
                    </span>
                    <span className={`${NUM} text-[11px] text-muted-foreground`}>
                      {result.latencyMs.toFixed(0)} ms · source: {result.source}
                    </span>
                  </div>
                  {result.status === 'NOT_FOUND' ? (
                    <p className="mt-2 text-[13px] text-rose-300">{result.message}</p>
                  ) : (
                    <div className="mt-2 grid gap-1 text-[13px] sm:grid-cols-2">
                      <div className="truncate">
                        <span className={LABEL}>Title </span>
                        {result.record.title}
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>Owner </span>
                        {result.record.owner}
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>Region </span>
                        <span className={NUM}>{result.record.region}</span>
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>Version </span>
                        <span className={NUM}>v{result.record.version}</span>
                      </div>
                      <div className="truncate sm:col-span-2">
                        <span className={LABEL}>Payload </span>
                        <span className={`${NUM} text-muted-foreground`}>
                          {Object.entries(result.record.payload)
                            .map(([k, v]) => `${k}=${v}`)
                            .join('  ')}
                        </span>
                      </div>
                    </div>
                  )}
                  {result.status === 'MISS_DB_HIT' && (
                    <p className="mt-2 text-[11px] text-amber-300/90">
                      Not on the shelf — fetched from the records vault and filed into the cache.
                      Repeat the lookup for a cache hit.
                    </p>
                  )}
                </div>
              )}

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div>
                  <div className={`${LABEL} mb-1.5`}>Records in vault ({records.length})</div>
                  <ScrollArea className="h-56 rounded-lg border border-white/10">
                    <div className="overflow-x-auto">
                      <Table className="min-w-[420px]">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Id</TableHead>
                            <TableHead>Kind</TableHead>
                            <TableHead>Title</TableHead>
                            <TableHead />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {records.map((rec) => (
                            <TableRow key={rec.id}>
                              <TableCell className={`${NUM} text-violet-300`}>{rec.id}</TableCell>
                              <TableCell className="text-muted-foreground">{rec.kind}</TableCell>
                              <TableCell className="max-w-[180px] truncate">{rec.title}</TableCell>
                              <TableCell className="text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 px-2 text-[11px]"
                                  onClick={() => {
                                    setQuery(rec.id);
                                    void runLookup(rec.id);
                                  }}
                                >
                                  Look up
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </ScrollArea>
                </div>

                <div>
                  <div className={`${LABEL} mb-1.5`}>Activity log</div>
                  <ScrollArea className="h-56 rounded-lg border border-white/10 p-2">
                    <ul className="flex flex-col gap-1">
                      {activity.length === 0 && (
                        <li className="px-1 py-2 text-[12px] text-muted-foreground">
                          No lookups yet.
                        </li>
                      )}
                      {activity.map((entry) => (
                        <li
                          key={entry.id}
                          className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 text-[12px] odd:bg-white/[0.02]"
                        >
                          <span className={`${NUM} text-muted-foreground`}>
                            {formatClock(entry.at)}
                          </span>
                          <span className={`${NUM} flex-1 truncate text-foreground`}>
                            {entry.recordId}
                          </span>
                          <span className={`${NUM} text-[11px] text-muted-foreground`}>
                            {entry.staffId}
                          </span>
                          <span
                            className={
                              entry.result === 'HIT'
                                ? 'text-emerald-400'
                                : entry.result === 'MISS_DB_HIT'
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                            }
                          >
                            {entry.result === 'HIT'
                              ? 'HIT'
                              : entry.result === 'MISS_DB_HIT'
                                ? 'DB'
                                : 'MISS'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </ScrollArea>
                </div>
              </div>

              <div className="mt-4">
                <div className={`${LABEL} mb-1.5`}>Staff</div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {staff.map((person) => (
                    <div
                      key={person.id}
                      className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] text-foreground">{person.name}</span>
                        <Badge
                          variant={person.state === 'idle' ? 'secondary' : 'info'}
                          size="sm"
                        >
                          {person.state}
                        </Badge>
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        {person.role} · desk: {person.desk}
                        {person.currentRecordId ? ` · ${person.currentRecordId}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </TabsPanel>

            {/* --------------------------------------------------------------- Router */}
            <TabsPanel value="router" className="px-4 py-4 sm:px-6">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <KpiTile
                  label="Nodes online"
                  value={`${onlineNodes}/${summary.totalNodes}`}
                  accent="text-sky-300"
                  hint={summary.connectionStatus}
                />
                <KpiTile label="Requests / 1m" value={String(summary.requests1m)} hint="live swarm feed" />
                <KpiTile label="In queue" value={String(summary.totalInQueue)} />
                <KpiTile label="Core load" value={`${summary.coreLoad}%`} />
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Live data from {summary.endpointUrl}
              </p>

              <div className="mt-4 overflow-x-auto rounded-lg border border-white/10">
                <Table className="min-w-[520px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Node</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Queue</TableHead>
                      <TableHead className="text-right">Load</TableHead>
                      <TableHead className="text-right">Work / 1m</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {nodes.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground">
                          Waiting for the live swarm feed…
                        </TableCell>
                      </TableRow>
                    )}
                    {nodes.map((node) => (
                      <TableRow key={node.id}>
                        <TableCell className={`${NUM} text-sky-300`}>{node.code}</TableCell>
                        <TableCell className="text-muted-foreground">{node.status}</TableCell>
                        <TableCell className={`${NUM} text-right`}>{node.inQueue}</TableCell>
                        <TableCell className={`${NUM} text-right`}>{Math.round(node.load)}%</TableCell>
                        <TableCell className={`${NUM} text-right`}>{node.workItems1m}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="mt-4 rounded-lg border border-white/12 bg-white/[0.03] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className={`${LABEL} text-foreground`}>Router device profile</div>
                  <Badge variant="warning" size="sm">
                    DUMMY DATA — ENDPOINT PENDING
                  </Badge>
                </div>
                {routerProfile ? (
                  <>
                    <div className="mt-2 grid gap-1.5 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
                      <div className="truncate">
                        <span className={LABEL}>Device </span>
                        <span className={NUM}>{routerProfile.id}</span>
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>Model </span>
                        {routerProfile.model}
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>Vendor </span>
                        {routerProfile.vendor}
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>Firmware </span>
                        <span className={NUM}>{routerProfile.firmware}</span>
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>Serial </span>
                        <span className={NUM}>{routerProfile.serial}</span>
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>Uptime </span>
                        <span className={NUM}>{formatUptime(routerProfile.uptimeSec)}</span>
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>Mgmt IP </span>
                        <span className={NUM}>{routerProfile.mgmtIp}</span>
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>WAN IP </span>
                        <span className={NUM}>{routerProfile.wanIp}</span>
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>Clients </span>
                        <span className={NUM}>{routerProfile.connectedClients}</span>
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>CPU </span>
                        <span className={NUM}>{routerProfile.cpuPct}%</span>
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>Memory </span>
                        <span className={NUM}>{routerProfile.memPct}%</span>
                      </div>
                      <div className="truncate">
                        <span className={LABEL}>Chassis </span>
                        <span className={NUM}>{routerProfile.tempC} °C</span>
                      </div>
                    </div>

                    <div className="mt-3 overflow-x-auto rounded-lg border border-white/10">
                      <Table className="min-w-[460px]">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Interface</TableHead>
                            <TableHead>Link</TableHead>
                            <TableHead className="text-right">Speed</TableHead>
                            <TableHead className="text-right">Rx</TableHead>
                            <TableHead className="text-right">Tx</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {routerProfile.interfaces.map((iface) => (
                            <TableRow key={iface.name}>
                              <TableCell className={NUM}>{iface.name}</TableCell>
                              <TableCell>
                                <span className={iface.up ? 'text-emerald-400' : 'text-rose-400'}>
                                  {iface.up ? 'up' : 'down'}
                                </span>
                              </TableCell>
                              <TableCell className={`${NUM} text-right text-muted-foreground`}>
                                {iface.speedMbps} Mbps
                              </TableCell>
                              <TableCell className={`${NUM} text-right`}>{iface.rxMbps}</TableCell>
                              <TableCell className={`${NUM} text-right`}>{iface.txMbps}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className={`${NUM} text-[11px] text-muted-foreground`}>
                        last seen {formatClock(new Date(routerProfile.lastSeenAt).getTime())}
                      </span>
                      <Button variant="secondary" size="sm" onClick={onRefreshRouterProfile}>
                        Refresh profile
                      </Button>
                    </div>
                  </>
                ) : (
                  <p className="mt-2 text-[13px] text-muted-foreground">Loading device profile…</p>
                )}
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Served through the RouterInfoSource interface — replace DummyRouterInfoSource with
                  an HTTP implementation when the endpoint is available. The swarm metrics above are
                  already live.
                </p>
              </div>
            </TabsPanel>
          </Tabs>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
