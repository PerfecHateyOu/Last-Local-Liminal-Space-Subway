/**
 * Stop-grouped Service Notebook overlay for LAST LOCAL.
 * Accessible from both post-ride Travel Report and Case Files -> Reports.
 *
 * Uses shared Overlay for focus trapping, Escape dismissal, and focus restoration,
 * inherits dossier paper tokens for High Contrast & Color Vision & --ui-scale support,
 * and accurately renders chronological mixed-route rides (including approach-only sections,
 * repeated route visits, 6 vs 6b, and historical reports lacking timing/notebook metadata).
 */
import React from 'react';
import { BookOpen, Camera, Bookmark, Radio, Eye, X, Info, ChevronDown } from 'lucide-react';
import type { GameEngine } from '../game/gameState';
import type { EvpTape } from '../game/evpManager';
import { formatDuration, type RideReport } from '../game/rideReports';
import { ROUTES } from '../game/routeManager';
import { buildServiceNotebook } from '../game/serviceNotebook';
import type { PolaroidPhoto } from '../types';
import { Overlay } from '../ui/Overlay';
import { TapePlayButton } from './TapePlayButton';

export interface ServiceNotebookProps {
  report: RideReport;
  prints: readonly PolaroidPhoto[];
  liveTapes?: readonly EvpTape[];
  isActiveRide?: boolean;
  engine?: GameEngine;
  onClose: () => void;
}

const CAR_NAMES = ['Car A', 'Car B', 'Car C'] as const;

export const ServiceNotebook: React.FC<ServiceNotebookProps> = ({
  report,
  prints,
  liveTapes = [],
  isActiveRide = false,
  engine,
  onClose,
}) => {
  const model = React.useMemo(
    () => buildServiceNotebook({ report, prints, liveTapes, isActiveRide }),
    [report, prints, liveTapes, isActiveRide]
  );

  const routeHeaderSummary = React.useMemo(() => {
    if (model.routesVisited.length <= 1) return `${model.finalRouteId} Line`;
    if (!model.chronologyVerified) {
      const unique = Array.from(new Set(model.routesVisited));
      return `Mixed-line ride (${unique.join(', ')} — order unverified)`;
    }
    return `Mixed-line ride (${model.routesVisited.join(' → ')})`;
  }, [model.routesVisited, model.finalRouteId, model.chronologyVerified]);

  return (
    <Overlay
      labelledBy="service-notebook-title"
      onClose={onClose}
      width="2xl"
      layer={60}
      backdropClassName="bg-black/80"
      panelClassName="bg-paper text-paper-ink rounded-sm border border-paper-faint"
      bodyClassName="p-4 sm:p-6"
      bodyTabIndex={0}
      bodyAriaLabel="Service Notebook stop-by-stop evidence"
      testId="service-notebook"
      header={
        <div className="flex items-start justify-between gap-3 border-b-2 border-paper-ink p-4 sm:p-5 pb-3 bg-paper">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 mb-1">
              {model.routesVisited.map((r, idx) => {
                const def = ROUTES[r];
                return (
                  <span
                    key={`${r}-${idx}`}
                    className="inline-flex items-center justify-center w-5 h-5 rounded-full font-mono text-3xs font-black"
                    style={{ backgroundColor: def.bulletColor, color: def.bulletTextColor }}
                  >
                    {r}
                  </span>
                );
              })}
              <span
                data-testid="notebook-route-summary"
                className="font-mono text-3xs font-bold uppercase tracking-wider text-paper-dim"
              >
                {routeHeaderSummary} · {model.filed ? 'Filed ride' : 'Off record'}
              </span>
            </div>
            <h2
              id="service-notebook-title"
              className="text-fluid-xl font-black uppercase tracking-tight leading-none flex items-center gap-2 text-paper-ink"
            >
              <BookOpen className="w-5 h-5 shrink-0" aria-hidden="true" />
              Service Notebook
            </h2>
            <p className="text-xs text-paper-dim mt-1">
              {report.endingTitle} · {formatDuration(report.durationSec)} · Stop-grouped evidence log
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Service Notebook"
            className="tap min-h-[44px] min-w-[44px] shrink-0 -mr-1 inline-flex items-center justify-center rounded border border-paper-line hover:bg-black/10 text-paper-ink transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      }
      footer={
        <div className="p-3 sm:p-4 border-t border-paper-faint bg-paper-2 flex items-center justify-between gap-3">
          <span className="font-mono text-3xs text-paper-dim">
            {model.stops.length} {model.stops.length === 1 ? 'stop' : 'stops'} · {model.totalAnomalies}{' '}
            {model.totalAnomalies === 1 ? 'anomaly' : 'anomalies'} · {model.totalEchoes}{' '}
            {model.totalEchoes === 1 ? 'echo' : 'echoes'} · {model.totalPrints}{' '}
            {model.totalPrints === 1 ? 'print' : 'prints'} · {model.totalTapes}{' '}
            {model.totalTapes === 1 ? 'tape' : 'tapes'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="tap min-h-[44px] min-w-[44px] px-5 py-2 bg-paper-ink hover:bg-[#2e312b] text-cream text-xs font-bold rounded transition-colors"
          >
            Close Notebook
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Summary Stat Strip */}
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-paper-ink" data-testid="notebook-summary">
          {(
            [
              ['Anomalies', model.totalAnomalies, Eye],
              ['Echoes', model.totalEchoes, Bookmark],
              ['Polaroids', model.totalPrints, Camera],
              ['EVP Tapes', model.totalTapes, Radio],
            ] as const
          ).map(([label, count, Icon]) => (
            <div key={label} className="px-2.5 py-2 rounded-sm border border-paper-line bg-paper-2/70">
              <dt className="font-mono text-3xs font-bold uppercase tracking-wider text-paper-dim flex items-center gap-1">
                <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                {label}
              </dt>
              <dd className="font-mono text-base font-black tabular-nums mt-0.5">{count}</dd>
            </div>
          ))}
        </dl>

        {/* Historical v1 compatibility note (when older report lacks per-stop print/tape links) */}
        {model.historicalNote && (
          <div
            role="note"
            data-testid="notebook-historical-note"
            className="p-3 rounded-sm border border-paper-faint bg-paper-2/80 text-xs text-paper-ink flex items-start gap-2"
          >
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-paper-dim" aria-hidden="true" />
            <span>{model.historicalNote}</span>
          </div>
        )}

        {/* Honest chronology note when an archived report lacks per-stop timing metadata */}
        {model.chronologyNote && (
          <div
            role="note"
            data-testid="notebook-chronology-note"
            className="p-3 rounded-sm border border-paper-faint bg-paper-2/80 text-xs text-paper-ink flex items-start gap-2"
          >
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-paper-dim" aria-hidden="true" />
            <span>{model.chronologyNote}</span>
          </div>
        )}

        {model.stops.length === 0 ? (
          <div className="py-10 text-center text-paper-dim border border-dashed border-paper-line rounded-sm bg-paper-2/40">
            <p className="font-bold text-sm text-paper-ink">No stop observations recorded</p>
            <p className="text-xs mt-1">
              Stops and evidence collected during this ride will appear here grouped by station.
            </p>
          </div>
        ) : (
          <ol className="space-y-2.5" data-testid="notebook-stop-list">
            {model.stops.map((sec) => {
              const routeDef = ROUTES[sec.routeId];
              const isRepeated = sec.key.includes('#');
              const sectionTestId = isRepeated
                ? `notebook-stop-${sec.routeId}-${sec.stop}-${sec.key.split('#')[1]}`
                : `notebook-stop-${sec.routeId}-${sec.stop}`;
              return (
                <li key={sec.key} data-testid={sectionTestId} data-stop-key={sec.key}>
                  <details
                    open={sec.itemCount > 0}
                    className="group rounded-sm border border-paper-line bg-paper-2/50 overflow-hidden"
                  >
                    <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer min-h-[44px] min-w-[44px] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 font-bold text-sm text-paper-ink hover:bg-black/5 select-none">
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <ChevronDown
                          className="w-4 h-4 text-paper-dim transition-transform -rotate-90 group-open:rotate-0 shrink-0"
                          aria-hidden="true"
                        />
                        <span
                          className="inline-flex items-center justify-center w-5 h-5 rounded-full font-mono text-3xs font-black shrink-0"
                          style={{ backgroundColor: routeDef.bulletColor, color: routeDef.bulletTextColor }}
                        >
                          {sec.routeId}
                        </span>
                        <span className="truncate">{sec.stationName}</span>
                        <span className="font-mono text-3xs font-bold text-paper-dim shrink-0">
                          · Stop {sec.stop}
                        </span>
                        {sec.approachOnly && (
                          <span className="font-mono text-4xs font-bold uppercase px-1.5 py-0.5 rounded-sm border border-paper-faint bg-paper text-paper-dim shrink-0">
                            Approach
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-3xs font-bold px-2 py-0.5 rounded-sm bg-paper-2 border border-paper-line text-paper-dim tabular-nums shrink-0">
                        {sec.itemCount} {sec.itemCount === 1 ? 'item' : 'items'}
                      </span>
                    </summary>

                    <div className="border-t border-paper-line px-3 py-2.5 bg-paper/60 space-y-2 text-xs">
                      {sec.itemCount === 0 ? (
                        <p className="italic text-paper-dim">No evidence recorded at this stop.</p>
                      ) : (
                        <ul className="space-y-2.5">
                          {sec.anomalies.map((item, idx) => (
                            <li key={`anom-${item.id}-${idx}`} className="flex items-start gap-2">
                              <span className="shrink-0 mt-0.5 px-1.5 py-0.5 rounded-sm bg-g-deep text-paper font-mono text-4xs font-bold uppercase">
                                Observation
                              </span>
                              <div className="min-w-0">
                                <div className="font-extrabold text-paper-ink">
                                  {item.title}
                                  {item.via && (
                                    <span className="ml-1.5 font-mono text-3xs font-semibold text-paper-dim">
                                      ({item.via === 'both' ? 'flag + photo' : item.via})
                                    </span>
                                  )}
                                </div>
                                <p className="text-2xs text-paper-dim leading-snug mt-0.5">{item.desc}</p>
                              </div>
                            </li>
                          ))}

                          {sec.echoes.map((item) => (
                            <li key={`echo-${item.id}`} className="flex items-start gap-2">
                              <span className="shrink-0 mt-0.5 px-1.5 py-0.5 rounded-sm bg-paper-ink text-cream font-mono text-4xs font-bold uppercase">
                                Echo
                              </span>
                              <div className="min-w-0">
                                <div className="font-extrabold text-paper-ink">
                                  {item.title}{' '}
                                  <span className="font-mono text-3xs font-semibold text-paper-dim">
                                    · {item.carLabel} · {formatDuration(item.t)}
                                  </span>
                                </div>
                              </div>
                            </li>
                          ))}

                          {sec.prints.map((item) => (
                            <li
                              key={`print-${item.id}`}
                              data-testid={`notebook-print-${item.id}`}
                              className="flex items-start gap-2.5"
                            >
                              {item.dataUrl ? (
                                <img
                                  src={item.dataUrl}
                                  alt={`Polaroid print from ${item.routeId} Line ${sec.stationName}`}
                                  className="w-12 h-12 rounded-xs border border-paper-faint object-cover shrink-0 bg-paper-ink"
                                  loading="lazy"
                                />
                              ) : (
                                <div
                                  className="w-12 h-12 rounded-xs border border-dashed border-paper-faint bg-paper-2 flex items-center justify-center font-mono text-4xs text-paper-dim text-center px-1 shrink-0"
                                  aria-label="Thumbnail not cached"
                                >
                                  PRINT
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded-sm bg-paper-2 border border-paper-faint font-mono text-4xs font-bold uppercase text-paper-ink">
                                    Polaroid
                                  </span>
                                  <strong className="text-paper-ink">
                                    {item.hasAnomalyInFrustum
                                      ? item.anomalyName || 'Anomaly caught on film'
                                      : 'No anomaly developed'}
                                  </strong>
                                </div>
                                <p className="font-mono text-3xs text-paper-dim mt-0.5">
                                  {item.routeId} Line · {CAR_NAMES[item.carIndex] ?? 'Car B'}
                                  {item.description ? ` · ${item.description}` : ''}
                                </p>
                              </div>
                            </li>
                          ))}

                          {sec.tapes.map((item) => {
                            const playableTape: EvpTape = {
                              signalId: item.signalId,
                              title: item.title,
                              stop: item.stop,
                              routeId: item.routeId,
                              stationName: item.stationName,
                              freq: item.freq,
                              transcript: item.transcript,
                              gt: item.gt,
                            };
                            return (
                              <li key={`tape-${item.signalId}-${item.stop}-${item.gt}`} className="flex items-start gap-2">
                                <span className="shrink-0 mt-0.5 px-1.5 py-0.5 rounded-sm bg-warn/30 border border-warn/70 font-mono text-4xs font-bold uppercase text-paper-ink">
                                  EVP Tape
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                      <strong className="text-paper-ink">{item.title}</strong>{' '}
                                      <span className="font-mono text-3xs text-paper-dim">{item.freq}</span>
                                    </div>
                                    {engine && <TapePlayButton engine={engine} tape={playableTape} tone="paper" />}
                                  </div>
                                  <p className="italic text-2xs text-paper-dim leading-snug mt-0.5">
                                    “{item.transcript}”
                                  </p>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Overlay>
  );
};
