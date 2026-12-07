/**
 * Reusable Post-Ride Report Details View for LAST LOCAL.
 * Used both inline on the post-ride ReportScreen and inside Case Files -> Ride Reports
 * when reviewing previous completed journeys.
 *
 * All metrics are strictly drawn from actual recorded gameplay data, with non-color-only
 * labels/symbols and spoiler-conscious presentation.
 */
import React from 'react';
import { ChevronDown, ChevronRight, Clock, Bookmark, Camera, Radio, ShieldAlert, CheckCircle2, XCircle, Compass } from 'lucide-react';
import { formatDuration, formatTimestamp, isValidRideReport, type RideReport } from '../game/rideReports';

interface RideReportDetailsProps {
  report: RideReport;
  /** When shown in Case Files archive viewer, include full header & core pillars too. */
  standalone?: boolean;
}

const TONE_BADGE: Record<'good' | 'warn' | 'bad' | 'neutral', { label: string; cls: string }> = {
  good: { label: 'OK', cls: 'bg-g-line/25 text-g-deep border-g-deep/40' },
  warn: { label: 'NOTE', cls: 'bg-warn/25 text-[#6d4b0f] border-warn/60' },
  bad: { label: 'ALERT', cls: 'bg-paper-red/15 text-paper-red border-paper-red/50' },
  neutral: { label: 'LOG', cls: 'bg-black/10 text-paper-dim border-paper-line' },
};

export const RideReportDetails: React.FC<RideReportDetailsProps> = ({ report, standalone = false }) => {
  const [timelineOpen, setTimelineOpen] = React.useState(false);

  if (!isValidRideReport(report)) return null;

  const totalAnomalies = report.anomalies.caught + report.anomalies.missed;
  const accuracyPct = totalAnomalies > 0 ? Math.round((report.anomalies.caught / totalAnomalies) * 100) : null;

  return (
    <div className="space-y-4 text-paper-ink" data-testid="ride-report-details">
      {standalone && (
        <div className="p-3.5 rounded-sm bg-white/70 border border-paper-line space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-paper-ink text-cream font-mono text-3xs font-bold tracking-wider">
              <Compass className="w-3.5 h-3.5 text-warn" aria-hidden="true" />
              <span>{report.endingBadge}</span>
            </div>
            <span className="font-mono text-3xs text-paper-dim">{formatTimestamp(report.completedAt)}</span>
          </div>
          <h3 className="text-base font-black text-paper-ink">{report.endingTitle}</h3>
          <p className="text-xs leading-relaxed text-paper-dim">{report.endingSummary}</p>
          <div className="flex flex-wrap gap-2 pt-1 font-mono text-3xs text-paper-ink">
            <span className="px-2 py-0.5 rounded bg-paper-2 border border-paper-line font-bold">
              {report.routeId} Line · {report.origin} → {report.terminus}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-paper-2 border border-paper-line font-bold">
              <Clock className="w-3 h-3" aria-hidden="true" />
              {formatDuration(report.durationSec)}
            </span>
            {report.nightmare && (
              <span className="px-2 py-0.5 rounded bg-[#7a1f14] text-[#ffd9d2] font-bold">NIGHTMARE</span>
            )}
          </div>
        </div>
      )}

      {/* Journey Summary Strip: Duration, Evidence, Echoes, Progression */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs" data-testid="ride-summary-stats">
        <div className="p-2.5 rounded-sm border border-paper-line bg-paper-2/60">
          <div className="font-mono text-3xs font-bold uppercase tracking-wider text-paper-dim flex items-center gap-1">
            <Clock className="w-3 h-3" aria-hidden="true" />
            Duration
          </div>
          <div className="font-mono text-sm font-black tabular-nums mt-0.5">{formatDuration(report.durationSec)}</div>
          <div className="text-3xs text-paper-dim truncate">{report.routeId} Line</div>
        </div>

        <div className="p-2.5 rounded-sm border border-paper-line bg-paper-2/60">
          <div className="font-mono text-3xs font-bold uppercase tracking-wider text-paper-dim flex items-center gap-1">
            <Camera className="w-3 h-3" aria-hidden="true" />
            Polaroids
          </div>
          <div className="font-mono text-sm font-black tabular-nums mt-0.5">{report.evidence.polaroidsTaken}</div>
          <div className="text-3xs text-paper-dim">
            {report.evidence.polaroidsWithAnomaly} anomaly {report.evidence.polaroidsWithAnomaly === 1 ? 'capture' : 'captures'}
          </div>
        </div>

        <div className="p-2.5 rounded-sm border border-paper-line bg-paper-2/60">
          <div className="font-mono text-3xs font-bold uppercase tracking-wider text-paper-dim flex items-center gap-1">
            <Radio className="w-3 h-3" aria-hidden="true" />
            EVP Tapes
          </div>
          <div className="font-mono text-sm font-black tabular-nums mt-0.5">{report.evidence.evpTapesRecorded}</div>
          <div className="text-3xs text-paper-dim">
            {report.evidence.evpTapesRecorded > 0 ? 'Recorded this ride' : 'None recorded'}
          </div>
        </div>

        <div className="p-2.5 rounded-sm border border-paper-line bg-paper-2/60">
          <div className="font-mono text-3xs font-bold uppercase tracking-wider text-paper-dim flex items-center gap-1">
            <Bookmark className="w-3 h-3" aria-hidden="true" />
            Echoes Found
          </div>
          <div className="font-mono text-sm font-black tabular-nums mt-0.5">{report.echoes.length}</div>
          <div className="text-3xs text-paper-dim">
            {report.echoes.length > 0 ? 'Optional discoveries' : 'None examined'}
          </div>
        </div>
      </div>

      {/* Sanity & Suspicion Progression */}
      <section aria-labelledby={`prog-h-${report.id}`} className="p-3 rounded-sm border border-paper-line bg-white/55 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 id={`prog-h-${report.id}`} className="font-black text-xs uppercase tracking-wide text-paper-ink">
            Sanity &amp; Suspicion Progression
          </h4>
          <span className="font-mono text-3xs text-paper-dim tabular-nums">
            Sanity {report.sanity.start} → {report.sanity.final} (min {report.sanity.min}, {report.sanity.retainedPct}% retained) · Peak Suspicion {report.suspicion.peak}
          </span>
        </div>

        {report.sanity.progression.length > 0 ? (
          <div
            className="flex items-end gap-1 h-12 pt-1 px-1 rounded bg-paper-2/70 border border-paper-line/70"
            role="img"
            aria-label={`Sanity across ${report.sanity.progression.length} recorded stops, ending at ${report.sanity.final} out of 100`}
          >
            {report.sanity.progression.map((pt, idx) => {
              const pct = Math.max(6, Math.min(100, pt.san));
              return (
                <div key={`${pt.stop}-${idx}`} className="flex-1 flex flex-col items-center justify-end h-full min-w-[6px]" title={`Stop ${pt.stop}: Sanity ${pt.san} (band ${pt.lo}–${pt.hi})`}>
                  <div
                    className={`w-full rounded-t-[2px] ${pt.san >= 60 ? 'bg-g-deep' : pt.san >= 30 ? 'bg-warn' : 'bg-paper-red'}`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-2xs italic text-paper-dim">No stop-by-stop sanity samples were recorded.</p>
        )}

        <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-3xs text-paper-dim">
          <span>
            Final Suspicion: <strong className="text-paper-ink">{report.suspicion.final}</strong>
          </span>
          <span>
            Peak Suspicion: <strong className="text-paper-ink">{report.suspicion.peak}</strong>
          </span>
          <span>
            Interventions: <strong className="text-paper-ink">{report.suspicion.interventions}</strong>
          </span>
          <span>
            Anomalies: <strong className="text-paper-ink">{report.anomalies.caught}/{totalAnomalies}</strong>
            {accuracyPct !== null ? ` (${accuracyPct}%)` : ''} · {report.anomalies.falseFlags} false flags
          </span>
        </div>
      </section>

      {/* Detected & Missed Anomalies (shown in standalone archive view, where ReportScreen's full table isn't above) */}
      {standalone && (
        <section aria-labelledby={`anom-h-${report.id}`} className="p-3 rounded-sm border border-paper-line bg-white/55 space-y-2">
          <h4 id={`anom-h-${report.id}`} className="font-black text-xs uppercase tracking-wide text-paper-ink">
            Anomalies Summary ({report.anomalies.caught} Detected · {report.anomalies.missed} Missed)
          </h4>
          {report.anomalies.detected.length === 0 && report.anomalies.missedList.length === 0 ? (
            <p className="text-2xs italic text-paper-dim">No manifested anomalies were recorded during this journey.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-2xs">
              <div>
                <div className="font-mono text-3xs font-bold uppercase text-g-deep mb-1">Detected ({report.anomalies.detected.length})</div>
                {report.anomalies.detected.length === 0 ? (
                  <p className="italic text-paper-dim">None caught.</p>
                ) : (
                  <ul className="space-y-1">
                    {report.anomalies.detected.map((a, idx) => (
                      <li key={`${a.id}-${idx}`} className="flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-g-deep shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          <strong className="font-mono">Stop {a.stop}:</strong> {a.title}
                          {a.via ? ` (${a.via === 'both' ? 'flag + photo' : a.via})` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <div className="font-mono text-3xs font-bold uppercase text-paper-red mb-1">Missed ({report.anomalies.missedList.length})</div>
                {report.anomalies.missedList.length === 0 ? (
                  <p className="italic text-paper-dim">None missed.</p>
                ) : (
                  <ul className="space-y-1">
                    {report.anomalies.missedList.map((a, idx) => (
                      <li key={`${a.id}-${idx}`} className="flex items-start gap-1.5">
                        <XCircle className="w-3.5 h-3.5 text-paper-red shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          <strong className="font-mono">Stop {a.stop}:</strong> {a.title}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Player Decisions & Recorded Outcomes */}
      <section aria-labelledby={`dec-h-${report.id}`} className="p-3 rounded-sm border border-paper-line bg-white/55 space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h4 id={`dec-h-${report.id}`} className="font-black text-xs uppercase tracking-wide text-paper-ink">
            Decisions &amp; Recorded Outcomes
          </h4>
          <span className="font-mono text-3xs text-paper-dim tabular-nums">
            {report.decisions.length} recorded
          </span>
        </div>
        {report.decisions.length === 0 ? (
          <p className="text-2xs italic text-paper-dim">No decisions were recorded on this ride.</p>
        ) : (
          <ol className="divide-y divide-paper-line/70 text-2xs">
            {report.decisions.map((d) => (
              <li key={d.seq} className="py-1.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                    <span className="font-mono text-3xs font-bold text-paper-dim">Stop {d.stop}</span>
                    <strong className="text-paper-ink">{d.prompt}</strong>
                    <span className="text-paper-dim">→ {d.choice}</span>
                  </div>
                  <div className="text-3xs text-paper-dim mt-0.5">{d.outcome}</div>
                </div>
                {d.correct !== undefined && (
                  <span
                    className={`shrink-0 px-1.5 py-0.5 rounded-sm font-mono text-4xs font-bold uppercase border ${
                      d.correct ? TONE_BADGE.good.cls : TONE_BADGE.bad.cls
                    }`}
                  >
                    {d.correct ? 'PASS' : 'SLIP'}
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* Echoes Discovered During Journey */}
      {report.echoes.length > 0 && (
        <section aria-labelledby={`echoes-h-${report.id}`} className="p-3 rounded-sm border border-paper-line bg-white/55 space-y-1.5">
          <h4 id={`echoes-h-${report.id}`} className="font-black text-xs uppercase tracking-wide text-paper-ink">
            Echoes Discovered This Ride ({report.echoes.length})
          </h4>
          <ul className="divide-y divide-paper-line/70 text-2xs">
            {report.echoes.map((e) => (
              <li key={e.id} className="py-1 flex items-center justify-between gap-2">
                <span>
                  <strong className="text-paper-ink">{e.title}</strong>{' '}
                  <span className="font-mono text-3xs text-paper-dim">({e.carLabel})</span>
                </span>
                <span className="font-mono text-3xs text-paper-dim shrink-0">
                  Stop {e.stop} · {formatDuration(e.t)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Expandable Chronological Timeline */}
      <section className="rounded-sm border border-paper-line bg-white/55 overflow-hidden" data-testid="ride-timeline-section">
        <button
          type="button"
          onClick={() => setTimelineOpen((v) => !v)}
          aria-expanded={timelineOpen}
          aria-controls={`ride-timeline-${report.id}`}
          className="tap min-h-[45px] w-full px-3 py-3 flex items-center justify-between gap-2 text-left hover:bg-black/5 transition-colors"
        >
          <span className="inline-flex items-center gap-1.5 font-black text-xs uppercase tracking-wide text-paper-ink">
            {timelineOpen ? (
              <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            Chronological Journey Timeline ({report.timeline.length} events)
          </span>
          <span className="font-mono text-3xs font-bold text-paper-dim uppercase">
            {timelineOpen ? 'Collapse' : 'Expand'}
          </span>
        </button>

        {timelineOpen && (
          <div id={`ride-timeline-${report.id}`} className="border-t border-paper-line px-3 py-2 bg-paper/70">
            {report.timeline.length === 0 ? (
              <p className="text-2xs italic text-paper-dim py-1">No timeline events were recorded.</p>
            ) : (
              <ol className="divide-y divide-paper-line/70 text-2xs">
                {report.timeline.map((ev) => {
                  const badge = TONE_BADGE[ev.tone] ?? TONE_BADGE.neutral;
                  return (
                    <li key={ev.seq} className="py-1.5 grid grid-cols-[3.5rem_1fr_auto] items-start gap-2">
                      <span className="font-mono text-3xs font-bold text-paper-dim tabular-nums">
                        {formatDuration(ev.t)}
                        <span className="block text-4xs">Stop {ev.stop}</span>
                      </span>
                      <div className="min-w-0">
                        <div className="font-bold text-paper-ink leading-snug">{ev.title}</div>
                        <div className="text-3xs text-paper-dim leading-snug">{ev.detail}</div>
                      </div>
                      <span className={`px-1.5 py-0.5 rounded-sm font-mono text-4xs font-bold border ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </section>

      {standalone && report.trials.length > 0 && (
        <div className="flex items-center gap-1.5 text-2xs text-paper-dim font-mono">
          <ShieldAlert className="w-3.5 h-3.5 text-paper-red shrink-0" aria-hidden="true" />
          <span>
            False Stop Trials: {report.trials.map((tr) => `Stop ${tr.stop} (${tr.depth} loops${tr.clean ? ', clean' : ''})`).join('; ')}
          </span>
        </div>
      )}
    </div>
  );
};
