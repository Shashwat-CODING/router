import type {
  HouseLogEntry,
  KouzuMetricsSnapshot,
  KouzuMetricsStatus,
} from '../engine/data/KouzuMetrics';
import { cn } from '../lib/utils';
import { ScrollArea } from './ui/scroll-area';

interface LiveMetricsPanelProps {
  metrics: KouzuMetricsSnapshot | null;
  log: HouseLogEntry[];
  status: KouzuMetricsStatus;
}

const STATUS_TEXT: Record<KouzuMetricsStatus, string> = {
  idle: 'Idle',
  connecting: 'Connecting…',
  live: 'Live · WebSocket',
  polling: 'Live · polling',
  offline: 'Offline · retrying',
};

const intFmt = new Intl.NumberFormat('en-US');
const fmtInt = (n: number) => intFmt.format(Math.round(n));
const fmt1 = (n: number) => n.toFixed(1);

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString('en-GB', { hour12: false });
}

/** 59-second per-second history as a small line; aria-hidden because the value is in text. */
function Sparkline({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) return <div className="h-5" aria-hidden="true" />;
  const max = Math.max(1, ...values);
  const step = 100 / (values.length - 1);
  const points = values
    .map((v, i) => `${(i * step).toFixed(2)},${(22 - (v / max) * 20).toFixed(2)}`)
    .join(' ');
  return (
    <svg
      viewBox="0 0 100 24"
      preserveAspectRatio="none"
      className={cn('h-5 w-full', className)}
      aria-hidden="true"
    >
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function MetricTile({
  label,
  value,
  hint,
  history,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  history?: number[];
  tone: string;
}) {
  return (
    <div className="min-w-0 rounded-md border border-white/10 bg-[#101829] px-2.5 py-2">
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate font-mono text-base font-semibold tabular-nums text-foreground">
        {value}
      </div>
      <div className="truncate font-mono text-xs tabular-nums text-muted-foreground">{hint}</div>
      {history ? <Sparkline values={history} className={tone} /> : null}
    </div>
  );
}

const LEVEL_TEXT: Record<HouseLogEntry['level'], string> = {
  info: 'OK',
  warn: 'WARN',
  error: 'ERR',
};

const LEVEL_CLASS: Record<HouseLogEntry['level'], string> = {
  info: 'text-success-foreground',
  warn: 'text-warning-foreground',
  error: 'text-destructive-foreground',
};

/** Real aggregate metrics from data.kouzu.in plus the live house log. */
export function LiveMetricsPanel({ metrics, log, status }: LiveMetricsPanelProps) {
  const isLive = status === 'live' || status === 'polling';

  return (
    <section aria-label="Live server metrics" className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="text-xs font-semibold text-foreground">Live server · data.kouzu.in</h2>
        <span
          className={cn(
            'font-mono text-xs',
            isLive ? 'text-success-foreground' : 'text-warning-foreground'
          )}
        >
          {STATUS_TEXT[status]}
          {metrics ? ` · ${formatTime(metrics.time)}` : ''}
        </span>
      </div>

      {metrics ? (
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-6">
          <MetricTile
            label="Requests"
            value={`${fmt1(metrics.requests.perSec)}/s`}
            hint={`${fmtInt(metrics.requests.total)} total · ${fmtInt(metrics.requests.live)} live`}
            history={metrics.history.requests}
            tone="text-sky-400"
          />
          <MetricTile
            label="Cache hit rate"
            value={`${fmt1(metrics.cache.hitRatePct)}%`}
            hint={`${fmt1(metrics.cache.hitsPerSec)} hit · ${fmt1(metrics.cache.missesPerSec)} miss /s`}
            history={metrics.history.cacheHits}
            tone="text-cyan-400"
          />
          <MetricTile
            label={metrics.database.connected ? 'Database · connected' : 'Database · offline'}
            value={`${fmt1(metrics.database.queriesPerSec)} q/s`}
            hint={`${fmt1(metrics.database.avgMs)} ms avg · pool ${metrics.database.pool.total}/${metrics.database.pool.max}`}
            history={metrics.history.dbQueries}
            tone="text-violet-400"
          />
          <MetricTile
            label="5xx errors"
            value={`${fmt1(metrics.requests.errors5xxPerSec)}/s`}
            hint={`${fmtInt(metrics.requests.status['5xx'])} since boot · ${fmtInt(metrics.database.errors)} DB`}
            history={metrics.history.errors5xx}
            tone="text-rose-400"
          />
          <MetricTile
            label="WebSocket viewers"
            value={fmtInt(metrics.websocket.clients)}
            hint={`peak ${fmtInt(metrics.websocket.peakClients)} · ${fmtInt(metrics.websocket.messagesSent)} sent`}
            tone="text-sky-400"
          />
          <MetricTile
            label="Server CPU"
            value={`${fmt1(metrics.process.cpuPct)}%`}
            hint={`${fmtInt(metrics.process.rssMb)} MB RSS · p95 ${fmtInt(metrics.requests.p95Ms)} ms`}
            tone="text-sky-400"
          />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {status === 'offline'
            ? 'Metrics stream unreachable. Retrying in the background.'
            : 'Waiting for the first snapshot…'}
        </p>
      )}

      <div className="min-w-0">
        <h3 className="mb-1 text-xs font-semibold text-foreground">
          House log <span className="font-normal text-muted-foreground">({log.length})</span>
        </h3>
        <ScrollArea className="h-24 rounded-md border border-white/10 sm:h-28">
          <ol aria-live="polite" className="flex flex-col p-1">
            {log.length === 0 ? (
              <li className="px-1.5 py-1 text-xs text-muted-foreground">No events yet.</li>
            ) : (
              log.map((entry) => (
                <li
                  key={entry.id}
                  className="flex min-w-0 items-baseline gap-2 rounded px-1.5 py-0.5 font-mono text-xs tabular-nums odd:bg-white/[0.03]"
                >
                  <span className="shrink-0 text-muted-foreground">{formatTime(entry.time)}</span>
                  <span className={cn('w-10 shrink-0 font-semibold', LEVEL_CLASS[entry.level])}>
                    {LEVEL_TEXT[entry.level]}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-foreground" title={entry.text}>
                    {entry.text}
                  </span>
                </li>
              ))
            )}
          </ol>
        </ScrollArea>
      </div>
    </section>
  );
}
