/**
 * Case Files Dossier Modal (Operation Skyward Phase 4)
 * Comprehensive transit archive with 4 dedicated tabs:
 * 1. Anomalies (13 cataloged anomalies with stats and classification)
 * 2. Polaroid Gallery (persistent developed prints with exposure stamp & zoom)
 * 3. Frequencies & Tapes (recorded broadcasts and secret station channels with audio player)
 * 4. Endings & Achievements (8 escape endings + career investigation badges)
 */
import React, { useState } from 'react';
import { X, Eye, Award, Image as ImageIcon, Radio, CheckCircle2, Lock, Bookmark, BookOpen, FileText, ArrowLeft, Clock, Users } from 'lucide-react';
import { GameEngine } from '../game/gameState';
import { PSYCH_CLASS, PSYCH_ENTRIES, PSYCH_IDS, entryState, loadArchive } from '../game/psychLog';
import { EVP_SIGNALS, loadEvpArchive, transcriptOf, titleOf, EvpTape } from '../game/evpManager';
import { ENDINGS, ENDING_IDS, loadEndingsArchive, endingText } from '../game/endings';
import { loadPersistentPolaroids, polaroidManager } from '../game/polaroidManager';
import { ACHIEVEMENTS, ACHIEVEMENT_IDS, loadAchievements } from '../game/achievements';
import { ECHOES, ECHO_CATEGORY_LABELS, countDiscoveredEchoes, loadEchoArchive } from '../game/echoes';
import {
  PASSENGERS,
  PASSENGER_IDS,
  getWitnessedPassengerCount,
  loadPassengerArchive,
} from '../game/passengerDossier';
import { formatDuration, formatTimestamp, loadRideReports, type RideReport } from '../game/rideReports';
import {
  EAS_FRAGMENTS,
  EAS_RECONSTRUCTION_SECRET,
  EAS_VARIANTS,
  EAS_VARIANT_IDS,
  getEasReconstructionCount,
  loadEasArchive,
} from '../game/easManager';
import { TapePlayButton } from './TapePlayButton';
import { RideReportDetails } from './RideReportDetails';
import { ServiceNotebook } from './ServiceNotebook';
import { Overlay } from '../ui/Overlay';
import { PolaroidPhoto } from '../types';
import { StatusChip } from '../ui/StatusChip';

export type CaseFilesTab = 'anomalies' | 'passengers' | 'echoes' | 'reports' | 'polaroids' | 'tapes' | 'endings';

interface CaseFilesModalProps {
  engine?: GameEngine;
  onClose: () => void;
  initialTab?: CaseFilesTab;
}

const CASE_TABS: readonly CaseFilesTab[] = ['anomalies', 'passengers', 'echoes', 'reports', 'polaroids', 'tapes', 'endings'];

export const CaseFilesModal: React.FC<CaseFilesModalProps> = ({
  engine,
  onClose,
  initialTab = 'anomalies',
}) => {
  const [activeTab, setActiveTab] = useState<CaseFilesTab>(initialTab);
  const [statusFilter, setStatusFilter] = useState<'all' | 'documented' | 'unconfirmed' | 'redacted'>('all');
  const [routeFilter, setRouteFilter] = useState<'all' | 'G' | 'L' | '7'>('all');
  const [echoCarFilter, setEchoCarFilter] = useState<'all' | 0 | 1 | 2>('all');
  const [selectedPhoto, setSelectedPhoto] = useState<PolaroidPhoto | null>(null);
  const [selectedReport, setSelectedReport] = useState<RideReport | null>(null);
  const [notebookReport, setNotebookReport] = useState<RideReport | null>(null);
  const tabRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  // Esc closes an enlarged print first (its own Overlay is on top), then the Case Files.

  // What's saved on this device (the last ride's result only exists after a ride ends).
  const archive = loadArchive();
  const documentedCount = PSYCH_IDS.filter((id) => entryState(archive[id]) === 'documented').length;

  const echoArchive = loadEchoArchive();
  const echoCount = countDiscoveredEchoes(echoArchive);

  const passengerArchive = loadPassengerArchive();
  const passengerCount = getWitnessedPassengerCount(passengerArchive);

  const rideReports = loadRideReports();

  const evpArchive = loadEvpArchive();
  const tapeCount = Object.keys(evpArchive).length;

  const easArchive = loadEasArchive();
  const easFragmentCount = getEasReconstructionCount(easArchive);
  const easVariantCount = EAS_VARIANT_IDS.filter((id) => Boolean(easArchive.encounteredVariants[id])).length;

  const endingsArchive = loadEndingsArchive();
  const endingCount = ENDING_IDS.filter((id) => !!endingsArchive[id]).length;

  const persistentPhotos = loadPersistentPolaroids();
  const currentPhotos = polaroidManager.photos ?? [];
  const allPhotos = [...currentPhotos, ...persistentPhotos].filter(
    (p, idx, arr) => arr.findIndex((x) => x.id === p.id) === idx
  );
  const storyPhotos = allPhotos.filter((p) => p.source !== 'freeplay');
  const freePlayPhotos = allPhotos.filter((p) => p.source === 'freeplay');

  const routeSightings = (['G', 'L', '7'] as const).map((r) => ({
    route: r,
    count: PSYCH_IDS.filter((id) => archive[id]?.routes?.includes(r)).length,
  }));

  const achievements = loadAchievements();
  const unlockedAchievementsCount = ACHIEVEMENT_IDS.filter((id) => !!achievements[id]).length;

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % CASE_TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + CASE_TABS.length) % CASE_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = CASE_TABS.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const nextTab = CASE_TABS[nextIdx];
      setActiveTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };

  return (
    <>
    <Overlay
      onClose={onClose}
      labelledBy="case-files-title"
      width="2xl"
      layer={50}
      backdropClassName="bg-black/90"
      panelClassName="bg-paper text-paper-ink rounded-sm border border-paper-faint"
      bodyClassName="p-4 sm:p-6"
      bodyTabIndex={0}
      bodyAriaLabel="Case Files content"
      testId="case-files"
      header={
        <>
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b-2 border-paper-ink p-4 sm:p-6 pb-3 relative z-10 bg-paper">
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-paper-ink text-cream text-3xs font-mono font-bold tracking-wider mb-1">
              <span className="w-3.5 h-3.5 rounded-full bg-g-line text-paper-ink font-black inline-flex items-center justify-center text-4xs">
                G
              </span>
              ARCHIVE DOSSIER
            </div>
            <h2 id="case-files-title" className="text-fluid-2xl font-black uppercase tracking-tight leading-none">
              Case Files
            </h2>
            {/* Summary stat row */}
            <dl className="mt-2.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-1.5 text-paper-ink">
              {(
                [
                  ['anomalies', 'Anomalies', `${documentedCount}/13`],
                  ['echoes', 'Echoes', `${echoCount}/${ECHOES.length}`],
                  ['reports', 'Reports', `${rideReports.length}`],
                  ['tapes', 'Tapes', `${tapeCount}/${EVP_SIGNALS.length}`],
                  ['endings', 'Endings', `${endingCount}/8`],
                  ['badges', 'Badges', `${unlockedAchievementsCount}/${ACHIEVEMENT_IDS.length}`],
                ] as const
              ).map(([id, label, value]) => (
                <div key={id} className="px-2 py-1 rounded-sm border border-paper-line bg-paper-2/60">
                  <dt className="font-mono text-3xs font-bold uppercase tracking-wider text-paper-dim">{label}</dt>
                  <dd data-testid={`stat-${id}`} className="font-mono text-sm font-black tabular-nums">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <button
            onClick={onClose}
            className="tap shrink-0 -mr-1 inline-flex items-center justify-center rounded hover:bg-black/10 active:translate-y-px text-paper-ink transition-colors focus-visible:outline-2 focus-visible:outline-paper-ink"
            aria-label="Close Case Files"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation: responsive grid with Arrow key support */}
        <div
          role="tablist"
          aria-label="Case Files sections"
          className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-px px-4 sm:px-6 pt-2 border-b border-paper-line bg-paper-2 relative z-10"
        >
          {(
            [
              ['anomalies', 'Anomalies', `${documentedCount}/13`, Eye],
              ['passengers', 'Riders', `${passengerCount}/${PASSENGER_IDS.length}`, Users],
              ['echoes', 'Echoes', `${echoCount}/${ECHOES.length}`, Bookmark],
              ['reports', 'Reports', `${rideReports.length}`, FileText],
              ['polaroids', 'Polaroids', `${allPhotos.length}`, ImageIcon],
              ['tapes', 'Tapes', `${tapeCount}`, Radio],
              ['endings', 'Endings', `${endingCount}/8`, Award],
            ] as const
          ).map(([id, label, count, Icon], idx) => {
            const on = activeTab === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  tabRefs.current[id] = el;
                }}
                role="tab"
                id={`cf-tab-${id}`}
                tabIndex={on ? 0 : -1}
                aria-selected={on}
                aria-controls="cf-panel"
                onClick={() => {
                  setActiveTab(id);
                  if (id !== 'reports') setSelectedReport(null);
                }}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`tap min-w-0 px-2 py-2 text-xs uppercase tracking-wider border-b-2 whitespace-nowrap inline-flex items-center justify-center gap-1 ${
                  on ? 'border-paper-ink text-paper-ink font-black bg-paper' : 'border-transparent text-paper-dim font-bold hover:text-paper-ink'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
                <span className="font-mono text-3xs tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>

        </>
      }
      footer={
        <div className="p-3 sm:p-4 border-t border-paper-faint bg-paper-2 flex justify-end relative z-10">
          <button
            onClick={onClose}
            className="tap px-5 py-2 bg-paper-ink hover:bg-[#2e312b] active:translate-y-px text-cream text-xs font-bold rounded transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper-ink"
          >
            Close
          </button>
        </div>
      }
    >
        {/* Subtle scanline overlay */}
        <div className="absolute inset-0 pointer-events-none transit-sign-raster opacity-20" />
        <div id="cf-panel" role="tabpanel" aria-labelledby={`cf-tab-${activeTab}`} className="relative z-10">
          {/* TAB 1: ANOMALIES: a card per anomaly, grouped by class */}
          {activeTab === 'anomalies' && (
            <div className="space-y-4">
              {/* Compact status & line filters + route discovery readout */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-paper-line">
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter anomalies by status">
                  {(
                    [
                      ['all', 'All'],
                      ['documented', 'Documented'],
                      ['unconfirmed', 'Unconfirmed'],
                      ['redacted', 'Undiscovered'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      aria-pressed={statusFilter === val}
                      className={`px-2 py-1 rounded-sm font-mono text-3xs uppercase tracking-wider transition-colors ${
                        statusFilter === val
                          ? 'bg-paper-ink text-cream font-black'
                          : 'bg-paper-2 text-paper-dim hover:text-paper-ink font-bold'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1" role="group" aria-label="Filter anomalies by subway line">
                  {(['all', 'G', 'L', '7'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRouteFilter(r)}
                      aria-pressed={routeFilter === r}
                      className={`px-2 py-1 rounded-sm font-mono text-3xs uppercase tracking-wider transition-colors ${
                        routeFilter === r
                          ? 'bg-paper-ink text-cream font-black'
                          : 'bg-paper-2 text-paper-dim hover:text-paper-ink font-bold'
                      }`}
                    >
                      {r === 'all' ? 'All Lines' : `${r} Line`}
                    </button>
                  ))}
                </div>
              </div>
              {routeSightings.some((s) => s.count > 0) && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-3xs text-paper-dim">
                  <span className="uppercase tracking-wider font-bold text-paper-ink">Line sightings:</span>
                  {routeSightings.map((s) => (
                    <span key={s.route} className="tabular-nums">
                      {s.route}: <strong className="text-paper-ink">{s.count}</strong>/13
                    </span>
                  ))}
                </div>
              )}
              {documentedCount === 0 && !PSYCH_IDS.some((id) => entryState(archive[id]) === 'unconfirmed') && (
                <p className="text-xs italic text-paper-dim">Nothing witnessed yet. Anomalies you see on a ride are filed here.</p>
              )}
              {(() => {
                const matchingIds = PSYCH_IDS.filter((id) => {
                  const rec = archive[id];
                  const st = entryState(rec);
                  if (statusFilter !== 'all' && st !== statusFilter) return false;
                  if (routeFilter !== 'all' && !rec?.routes?.includes(routeFilter)) return false;
                  return true;
                });
                if (matchingIds.length === 0) {
                  return (
                    <p className="py-6 text-center text-xs italic text-paper-dim">
                      No anomaly entries match the current filter.
                    </p>
                  );
                }
                return PSYCH_CLASS.map((cls, tier) => {
                  const ids = matchingIds.filter((id) => PSYCH_ENTRIES[id].tier === tier);
                  if (!ids.length) return null;
                  return (
                    <section key={cls} aria-labelledby={`cf-class-${cls}`}>
                      <h3 id={`cf-class-${cls}`} className="mb-2 font-mono text-2xs font-bold uppercase tracking-[0.18em] text-paper-dim">
                        Class {cls}
                      </h3>
                      <ul className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                        {ids.map((id) => {
                          const def = PSYCH_ENTRIES[id];
                          const state = entryState(archive[id]);
                          const rec = archive[id];
                          if (state === 'redacted') {
                            return (
                              <li key={id} data-state="redacted" className="p-2 rounded-sm border border-dashed border-paper-line bg-black/5 text-paper-dim" aria-label={`Class ${cls}, not yet witnessed`}>
                                <div className="aspect-[4/3] rounded-sm bg-paper-2 flex items-center justify-center">
                                  <Lock className="w-4 h-4 opacity-50" aria-hidden="true" />
                                </div>
                                <div className="mt-1.5 h-3 w-3/4 rounded-sm bg-paper-ink/80" aria-hidden="true" />
                                <div className="mt-1 h-2 w-1/2 rounded-sm bg-paper-ink/25" aria-hidden="true" />
                              </li>
                            );
                          }
                          return (
                            <li key={id} data-state={state} className="p-2 rounded-sm border border-paper-line bg-white/60 text-paper-ink">
                              {/* A polaroid slot */}
                              <div className="aspect-[4/3] rounded-sm bg-film p-1 shadow-sm border border-paper-line">
                                <div className="w-full h-full rounded-[1px] bg-paper-ink/90 flex items-center justify-center">
                                  <Eye className="w-4 h-4 text-film-2/70" aria-hidden="true" />
                                </div>
                              </div>
                              <div className="mt-1.5 flex items-start justify-between gap-1">
                                <strong className="font-extrabold text-xs leading-tight">{def.title}</strong>
                              </div>
                              <StatusChip state={state} className="mt-1" />
                              {state === 'documented' ? (
                                <>
                                  <p className="mt-1 text-2xs leading-snug text-[#3a3b34]">{def.note}</p>
                                  <p className="mt-1 font-mono text-3xs text-paper-dim">
                                    Seen {rec.seen}× · caught {rec.caught}
                                  </p>
                                </>
                              ) : (
                                <p className="mt-1 text-2xs italic leading-snug text-paper-dim">Seen, not flagged in time.</p>
                              )}
                              {(rec.routes?.length || rec.lastStation) && (
                                <p className="mt-0.5 font-mono text-4xs text-paper-dim truncate">
                                  {rec.routes?.length ? `${rec.routes.join('·')} Line` : ''}
                                  {rec.routes?.length && rec.lastStation ? ' · ' : ''}
                                  {rec.lastStation || ''}
                                </p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                });
              })()}
            </div>
          )}

          {/* TAB 1B: PASSENGER DOSSIER (8 Recurring Commuters across Cars A, B, C) */}
          {activeTab === 'passengers' && (
            <div className="space-y-4" data-testid="cf-passengers-panel">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5 border-b border-paper-line">
                <div>
                  <h3 className="font-black text-sm uppercase tracking-tight text-paper-ink">
                    Passenger Manifest ({passengerCount} of {PASSENGER_IDS.length} Observed)
                  </h3>
                  <p className="text-xs text-paper-dim mt-0.5">
                    Recurring riders aboard the 11:47 PM local. Observe them across Cars A, B, and C to log their schedules and missable behaviors.
                  </p>
                </div>
              </div>
              <div
                className="h-1.5 rounded-sm bg-paper-line overflow-hidden"
                role="img"
                aria-label={`${passengerCount} of ${PASSENGER_IDS.length} recurring passengers observed`}
              >
                <div
                  className="h-full bg-g-deep transition-all duration-300"
                  style={{ width: `${(passengerCount / PASSENGER_IDS.length) * 100}%` }}
                />
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {PASSENGER_IDS.map((id) => {
                  const def = PASSENGERS[id];
                  const rec = passengerArchive[id];
                  const seen = !!rec;
                  const carLabel = def.carIndex === 0 ? 'Car A' : def.carIndex === 1 ? 'Car B' : 'Car C';
                  return (
                    <li
                      key={id}
                      data-testid={`passenger-card-${id}`}
                      data-observed={seen ? 'true' : 'false'}
                      className={`p-3 rounded-sm border ${
                        seen
                          ? 'bg-white/75 border-paper-ink/40 text-paper-ink'
                          : 'bg-black/5 border-dashed border-paper-line text-paper-dim'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-mono text-4xs font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-paper-2 border border-paper-line text-paper-ink">
                          {carLabel} · Stops {def.boardStop}–{def.exitStop}
                        </span>
                        {seen ? (
                          <span className="inline-flex items-center gap-1 font-mono text-4xs font-bold text-g-deep">
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            LOGGED {rec.ridesSeen}×
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-mono text-4xs font-bold text-paper-dim">
                            <Lock className="w-3 h-3" aria-hidden="true" />
                            UNOBSERVED
                          </span>
                        )}
                      </div>
                      {seen ? (
                        <>
                          <h4 className="font-extrabold text-sm text-paper-ink">{def.name}</h4>
                          <p className="font-mono text-3xs text-paper-dim mt-0.5">{def.role}</p>
                          <p className="font-mono text-4xs text-paper-dim mt-1">{def.schedule}</p>
                          <p className="mt-1.5 text-xs leading-relaxed text-[#2b2d26]">{def.routine}</p>
                          <div className="mt-2 pt-1.5 border-t border-paper-line/80 text-2xs">
                            {rec.missableWitnessed ? (
                              <p className="text-g-deep font-semibold leading-snug">
                                Field note: {def.missable}
                              </p>
                            ) : (
                              <p className="italic text-paper-dim">
                                Field note redacted — stay alert during mid-ride encounters.
                              </p>
                            )}
                          </div>
                        </>
                      ) : (
                        <>
                          <h4 className="font-bold text-xs text-paper-dim italic mt-1">Unidentified rider ({carLabel})</h4>
                          <p className="mt-1 text-2xs leading-snug text-paper-dim">
                            Look toward fellow commuters across Cars A, B, and C during Story Mode rides to file their profile.
                          </p>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* TAB 2: ECHOES (13 Optional Environmental Discoveries across Cars A, B, C) */}
          {activeTab === 'echoes' && (
            <div className="space-y-4" data-testid="cf-echoes-panel">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-paper-line">
                <div>
                  <h3 className="font-black text-sm uppercase tracking-tight text-paper-ink">
                    Environmental Echoes ({echoCount} of {ECHOES.length} Discovered)
                  </h3>
                  <p className="text-xs text-paper-dim mt-0.5">
                    Optional objects, notes, and maintenance records left across Cars A, B, and C. Never affects scoring or endings.
                  </p>
                </div>
                <div className="flex items-center gap-1" role="group" aria-label="Filter Echoes by subway car">
                  {(
                    [
                      ['all', 'All Cars'],
                      [0, 'Car A'],
                      [1, 'Car B'],
                      [2, 'Car C'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={String(val)}
                      type="button"
                      onClick={() => setEchoCarFilter(val)}
                      aria-pressed={echoCarFilter === val}
                      className={`tap px-2.5 py-1 rounded-sm font-mono text-3xs uppercase tracking-wider transition-colors ${
                        echoCarFilter === val
                          ? 'bg-paper-ink text-cream font-black'
                          : 'bg-paper-2 text-paper-dim hover:text-paper-ink font-bold'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className="h-1.5 rounded-sm bg-paper-line overflow-hidden"
                role="img"
                aria-label={`${echoCount} of ${ECHOES.length} Echoes discovered`}
              >
                <div
                  className="h-full bg-g-deep transition-all duration-300"
                  style={{ width: `${(echoCount / ECHOES.length) * 100}%` }}
                />
              </div>

              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {ECHOES.filter((e) => echoCarFilter === 'all' || e.carIndex === echoCarFilter).map((echo) => {
                  const rec = echoArchive[echo.id];
                  const found = !!rec;
                  return (
                    <li
                      key={echo.id}
                      data-testid={`echo-card-${echo.id}`}
                      data-discovered={found ? 'true' : 'false'}
                      className={`p-3 rounded-sm border ${
                        found
                          ? 'bg-white/75 border-paper-ink/40 text-paper-ink'
                          : 'bg-black/5 border-dashed border-paper-line text-paper-dim'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                        <span className="font-mono text-4xs font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-paper-2 border border-paper-line text-paper-ink">
                          {echo.carLabel} · {ECHO_CATEGORY_LABELS[echo.category]}
                        </span>
                        {found ? (
                          <span className="inline-flex items-center gap-1 font-mono text-4xs font-bold text-g-deep">
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            ARCHIVED
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-mono text-4xs font-bold text-paper-dim">
                            <Lock className="w-3 h-3" aria-hidden="true" />
                            UNDISCOVERED
                          </span>
                        )}
                      </div>
                      {found ? (
                        <>
                          <h4 className="font-extrabold text-sm text-paper-ink">{echo.title}</h4>
                          <p className="font-mono text-3xs text-paper-dim mt-0.5">{echo.where}</p>
                          <p className="mt-1.5 text-xs leading-relaxed text-[#2b2d26]">{echo.body}</p>
                          {(rec.routeId || rec.stopName) && (
                            <p className="mt-1.5 font-mono text-4xs text-paper-dim">
                              Found {rec.routeId ? `on ${rec.routeId} Line` : ''}
                              {rec.stopName ? ` near ${rec.stopName}` : ''}
                            </p>
                          )}
                        </>
                      ) : (
                        <>
                          <h4 className="font-bold text-xs text-paper-dim italic mt-1">Unexamined object in {echo.carLabel}</h4>
                          <p className="mt-1 text-2xs leading-snug text-paper-dim">
                            Look under benches, along window ledges, and near the bulkheads while riding.
                          </p>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* TAB 3: ARCHIVED POST-RIDE REPORTS */}
          {activeTab === 'reports' && (
            <div className="space-y-4" data-testid="cf-reports-panel">
              {selectedReport ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedReport(null)}
                      className="tap min-h-11 inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-paper-2 border border-paper-line hover:border-paper-ink text-xs font-bold text-paper-ink"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      Back to archived journeys
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotebookReport(selectedReport)}
                      className="tap min-h-[44px] min-w-[44px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-paper-ink hover:bg-[#2e312b] text-cream text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper-ink"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-g-line shrink-0" aria-hidden="true" />
                      Service Notebook
                    </button>
                  </div>
                  <RideReportDetails report={selectedReport} standalone />
                </div>
              ) : rideReports.length === 0 ? (
                <div className="py-12 text-center text-paper-mute">
                  <FileText className="w-10 h-10 mx-auto mb-2 opacity-50" aria-hidden="true" />
                  <p className="font-bold text-sm">No archived ride reports yet</p>
                  <p className="text-xs mt-1">
                    Complete a full Story Mode ride to archive its stop-by-stop journey report here.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-paper-line">
                    <h3 className="font-black text-sm uppercase tracking-tight text-paper-ink">
                      Completed Story Mode Journeys ({rideReports.length})
                    </h3>
                    <span className="font-mono text-3xs text-paper-dim">Newest first (up to 20 kept)</span>
                  </div>
                  <ul className="space-y-2">
                    {rideReports.map((rep) => {
                      const totalA = rep.anomalies.caught + rep.anomalies.missed;
                      return (
                        <li key={rep.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedReport(rep)}
                            data-testid={`archived-report-${rep.id}`}
                            className="tap w-full p-3 rounded-sm border border-paper-line bg-white/75 hover:border-paper-ink hover:bg-white text-left transition-all"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="px-1.5 py-0.5 rounded bg-paper-ink text-cream font-mono text-3xs font-black">
                                  {rep.routeId}
                                </span>
                                <strong className="text-sm text-paper-ink truncate">{rep.endingTitle}</strong>
                                {rep.nightmare && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#7a1f14] text-[#ffd9d2] font-mono text-4xs font-bold">
                                    NIGHTMARE
                                  </span>
                                )}
                              </div>
                              <span className="font-mono text-3xs text-paper-dim shrink-0">
                                {formatTimestamp(rep.completedAt)}
                              </span>
                            </div>
                            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-mono text-3xs text-paper-dim">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" aria-hidden="true" />
                                {formatDuration(rep.durationSec)}
                              </span>
                              <span>Sanity {rep.sanity.retainedPct}%</span>
                              <span>Peak Sus {rep.suspicion.peak}</span>
                              <span>
                                Anomalies {rep.anomalies.caught}/{totalA}
                              </span>
                              <span>Echoes {rep.echoes.length}</span>
                              <span>
                                Evidence {rep.evidence.polaroidsTaken}P / {rep.evidence.evpTapesRecorded}T
                              </span>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: POLAROID GALLERY */}
          {activeTab === 'polaroids' && (
            <div className="space-y-5">
              {allPhotos.length === 0 ? (
                <div className="py-12 text-center text-paper-mute">
                  <ImageIcon className="w-10 h-10 mx-auto mb-2 opacity-50" aria-hidden="true" />
                  <p className="font-bold text-sm">No Polaroids yet</p>
                  <p className="text-xs mt-1">{engine?.isTouch ? 'Tap Camera' : 'Press C'} on the train to take one. Prints develop after the ride.</p>
                </div>
              ) : (
                <>
                  {storyPhotos.length > 0 && (
                    <section aria-label="Story evidence prints">
                      {freePlayPhotos.length > 0 && (
                        <h3 className="mb-2 font-mono text-2xs font-bold uppercase tracking-[0.18em] text-paper-dim">
                          Story Evidence ({storyPhotos.length})
                        </h3>
                      )}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {storyPhotos.map((photo) => (
                          <button
                            type="button"
                            key={photo.id}
                            onClick={() => setSelectedPhoto(photo)}
                            className="cursor-pointer bg-[#f7f5ed] p-2 rounded shadow-md border border-paper-line hover:border-paper-ink hover:shadow-lg transition-all text-center group"
                          >
                            <div className="aspect-square bg-paper-ink rounded-sm overflow-hidden mb-1.5 relative flex items-center justify-center">
                              {photo.dataUrl ? (
                                <img
                                  src={photo.dataUrl}
                                  alt={`Polaroid at ${photo.stationName || `stop ${photo.stop}`}`}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-3xs font-mono text-faint">SILVER PRINT</span>
                              )}
                              {photo.hasAnomalyInFrustum && (
                                <StatusChip state="caught" className="absolute top-1 right-1" />
                              )}
                            </div>
                            <div className="text-3xs font-mono text-paper-dim truncate">
                              {photo.routeId} · {photo.stationName || `Stop ${photo.stop}`} · Car {photo.carIndex === 0 ? 'A' : photo.carIndex === 1 ? 'B' : 'C'}
                            </div>
                            <div className="text-2xs font-bold text-paper-ink truncate mt-0.5">
                              {photo.hasAnomalyInFrustum ? photo.anomalyName || 'Anomaly Caught' : 'Standard Car'}
                            </div>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {freePlayPhotos.length > 0 && (
                    <section aria-label="Free Play session prints" className="pt-3 border-t border-paper-line">
                      <h3 className="mb-2 font-mono text-2xs font-bold uppercase tracking-[0.18em] text-paper-dim">
                        Free Play Session Prints ({freePlayPhotos.length} · Not Filed)
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {freePlayPhotos.map((photo) => (
                          <button
                            type="button"
                            key={photo.id}
                            onClick={() => setSelectedPhoto(photo)}
                            className="cursor-pointer bg-[#f7f5ed] p-2 rounded shadow-md border border-dashed border-paper-line hover:border-paper-ink transition-all text-center group"
                          >
                            <div className="aspect-square bg-paper-ink rounded-sm overflow-hidden mb-1.5 relative flex items-center justify-center">
                              {photo.dataUrl ? (
                                <img
                                  src={photo.dataUrl}
                                  alt={`Free Play snapshot at ${photo.stationName || `stop ${photo.stop}`}`}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-3xs font-mono text-faint">FREE PLAY</span>
                              )}
                            </div>
                            <div className="text-3xs font-mono text-paper-dim truncate">
                              {photo.routeId} · {photo.stationName || `Stop ${photo.stop}`} · Car {photo.carIndex === 0 ? 'A' : photo.carIndex === 1 ? 'B' : 'C'}
                            </div>
                            <div className="text-2xs font-bold text-paper-dim truncate mt-0.5">
                              Free Play Snapshot
                            </div>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 3: FREQUENCIES & TAPES */}
          {activeTab === 'tapes' && (
            <div className="space-y-3">
              <p className="text-xs text-paper-dim leading-relaxed mb-3">
                Microcassette transmissions intercepted across 70–180 kHz. Audio tapes can be replayed through the recorder speaker.
              </p>
              <ul className="divide-y divide-paper-line text-xs">
                {EVP_SIGNALS.map((sig) => {
                  const entry = evpArchive[sig.id];
                  const discovered = !!entry;
                  const transcript = transcriptOf(sig);

                  // Create dummy tape object for player
                  const tapeObj: EvpTape = {
                    signalId: sig.id,
                    title: titleOf(sig),
                    stop: `Stops ${sig.stops.join('-')}`,
                    freq: 'Carrier Wave',
                    transcript,
                    gt: 0,
                  };

                  return (
                    <li key={sig.id} className="py-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-3xs font-bold text-paper-dim uppercase tracking-wider">
                              [{sig.category.toUpperCase()}]
                            </span>
                            {discovered ? (
                              <span className="px-1.5 py-0.2 rounded text-4xs font-bold bg-g-line/30 text-g-deep">
                                CAPTURED ({entry.count}x)
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.2 rounded text-4xs font-bold bg-black/10 text-paper-dim">
                                UNDISCOVERED
                              </span>
                            )}
                          </div>
                          <h4 className="font-bold text-sm text-paper-ink mt-0.5">{titleOf(sig)}</h4>
                        </div>
                        {discovered && engine && (
                          <TapePlayButton engine={engine} tape={tapeObj} tone="paper" />
                        )}
                      </div>

                      {discovered ? (
                        <div className="mt-2 p-2 rounded bg-black/5 border border-paper-line text-2xs font-mono leading-relaxed text-[#2a2b25]">
                          “{transcript}”
                        </div>
                      ) : (
                        <p className="mt-1 text-xs italic text-paper-dim">
                          Broadcast signal not yet intercepted. Tune during Stops {sig.stops.join(', ')} to lock onto this frequency.
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>

              {/* Emergency Alert System (02:47 AM) Fragment Reconstruction Dossier */}
              <section
                aria-label="Emergency Alert Broadcast Reconstruction"
                data-testid="eas-archive-dossier"
                className="mt-5 pt-4 border-t-2 border-paper-ink/25 space-y-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="font-black text-sm uppercase tracking-tight text-paper-ink">
                      Emergency Broadcast Archive (02:47 AM)
                    </h3>
                    <p className="text-xs text-paper-dim mt-0.5">
                      Corrupted transit override fragments collected during active Emergency Alert encounters. Recover all 5 to decode the full containment log.
                    </p>
                  </div>
                  <div className="font-mono text-3xs font-bold uppercase tracking-wider text-paper-dim tabular-nums">
                    Variants {easVariantCount}/{EAS_VARIANT_IDS.length} · Fragments {easFragmentCount}/{EAS_FRAGMENTS.length}
                  </div>
                </div>

                <div
                  className="h-1.5 rounded-sm bg-paper-line overflow-hidden"
                  role="img"
                  aria-label={`${easFragmentCount} of ${EAS_FRAGMENTS.length} emergency broadcast fragments reconstructed`}
                >
                  <div
                    className="h-full bg-[#8f2419] transition-all duration-300"
                    style={{ width: `${(easFragmentCount / EAS_FRAGMENTS.length) * 100}%` }}
                  />
                </div>

                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {EAS_FRAGMENTS.map((frag) => {
                    const rec = easArchive.fragments[frag.id];
                    const found = Boolean(rec);
                    return (
                      <li
                        key={frag.id}
                        data-testid={`eas-fragment-${frag.id}`}
                        data-discovered={found ? 'true' : 'false'}
                        className={`p-2.5 rounded-sm border ${
                          found
                            ? 'bg-white/75 border-paper-ink/40 text-paper-ink'
                            : 'bg-black/5 border-dashed border-paper-line text-paper-dim'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span className="font-mono text-4xs font-bold uppercase tracking-wider text-paper-dim">
                            {rec ? `${rec.routeId} LINE CAPTURE` : 'CORRUPTED PACKET'}
                          </span>
                          {found ? (
                            <span className="font-mono text-4xs font-bold text-[#8f2419]">DECODED</span>
                          ) : (
                            <Lock className="w-3 h-3 text-paper-dim" aria-hidden="true" />
                          )}
                        </div>
                        <h4 className="font-bold text-xs text-paper-ink">
                          {found ? frag.title : 'Unrecovered Broadcast Fragment'}
                        </h4>
                        <p className="mt-1 text-2xs leading-snug text-[#2b2d26]">
                          {found ? frag.decodedLine : `Hint: ${frag.source}.`}
                        </p>
                      </li>
                    );
                  })}
                </ul>

                {easFragmentCount >= EAS_FRAGMENTS.length ? (
                  <div
                    data-testid="eas-reconstruction-secret"
                    className="p-3 rounded-sm border border-[#8f2419]/60 bg-[#8f2419]/10 text-paper-ink space-y-1"
                  >
                    <div className="font-mono text-3xs font-black uppercase tracking-[0.14em] text-[#8f2419]">
                      Full Reconstruction Unlocked
                    </div>
                    <p className="font-mono text-xs leading-relaxed text-paper-ink">
                      {EAS_RECONSTRUCTION_SECRET}
                    </p>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-sm border border-dashed border-paper-line bg-black/5 text-2xs font-mono text-paper-dim">
                    CONTAINMENT LOG [02:47 AM] — LOCKED ({EAS_FRAGMENTS.length - easFragmentCount} fragment
                    {EAS_FRAGMENTS.length - easFragmentCount === 1 ? '' : 's'} remaining)
                  </div>
                )}

                {easVariantCount > 0 && (
                  <div className="pt-2 border-t border-paper-line/80 flex flex-wrap gap-1.5">
                    {EAS_VARIANT_IDS.filter((id) => Boolean(easArchive.encounteredVariants[id])).map((id) => (
                      <span
                        key={id}
                        className="px-2 py-0.5 rounded-sm bg-paper-2 border border-paper-line font-mono text-4xs font-bold text-paper-ink"
                      >
                        {EAS_VARIANTS[id].title} ({easArchive.encounteredVariants[id]?.count}×)
                      </span>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 4: ENDINGS & ACHIEVEMENTS */}
          {activeTab === 'endings' && (
            <div className="space-y-6">
              {/* Escape Endings Section */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-black text-sm uppercase tracking-tight text-paper-ink">
                    Classified Escape Endings ({endingCount} of {ENDING_IDS.length} Unlocked)
                  </h3>
                  <span className="font-mono text-xs text-paper-dim">
                    {Math.round((endingCount / ENDING_IDS.length) * 100)}% COMPLETE
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {ENDING_IDS.map((id) => {
                    const def = ENDINGS[id];
                    const entry = endingsArchive[id];
                    const isReached = !!entry;
                    const text = endingText(def);

                    return (
                      <div
                        key={id}
                        className={`p-2.5 rounded border transition-all ${
                          isReached
                            ? 'bg-white/70 border-paper-ink/40 text-paper-ink'
                            : 'bg-black/5 border-dashed border-paper-line text-paper-dim'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span className="font-mono font-bold text-4xs uppercase tracking-wider text-paper-dim">
                            {isReached ? def.badge : '[REDACTED]'}
                          </span>
                          {isReached ? (
                            <span className="font-mono text-4xs font-bold text-g-deep">
                              REACHED {entry.count}x
                            </span>
                          ) : (
                            <Lock className="w-3 h-3 text-faint" />
                          )}
                        </div>
                        <h4 className="font-bold text-xs text-paper-ink">{isReached ? def.title : 'Undocumented Outcome'}</h4>
                        {isReached && <p className="mt-1 text-2xs leading-snug">{text.summary}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Career Achievements Section */}
              <div className="pt-4 border-t border-paper-line">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-black text-sm uppercase tracking-tight text-paper-ink">
                    Investigation Career Badges ({unlockedAchievementsCount} of {ACHIEVEMENT_IDS.length})
                  </h3>
                  <span className="font-mono text-xs text-paper-dim">
                    {Math.round((unlockedAchievementsCount / ACHIEVEMENT_IDS.length) * 100)}% UNLOCKED
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {ACHIEVEMENT_IDS.map((id) => {
                    const ach = ACHIEVEMENTS[id];
                    const unlocked = !!achievements[id];

                    return (
                      <div
                        key={id}
                        className={`p-2.5 rounded border flex items-start gap-2.5 transition-all ${
                          unlocked
                            ? 'bg-white/80 border-g-line text-paper-ink shadow-sm'
                            : 'bg-black/5 border-paper-line text-paper-dim'
                        }`}
                      >
                        <div
                          className={`w-7 h-7 shrink-0 rounded flex items-center justify-center font-mono font-black text-3xs ${
                            unlocked
                              ? 'bg-paper-ink text-g-line'
                              : 'bg-black/10 text-faint'
                          }`}
                        >
                          {unlocked || !ach.secret ? ach.badge : '?'}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <h4 className="font-bold text-xs truncate text-paper-ink">{unlocked || !ach.secret ? ach.title : '???'}</h4>
                            {unlocked && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-g-line shrink-0" />
                            )}
                          </div>
                          <p className="mt-0.5 text-2xs leading-snug text-paper-dim">
                            {unlocked ? ach.description : 'Not yet earned.'}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

    </Overlay>
      {/* An enlarged print, on top of the files (Esc or the backdrop closes it first). */}
      {selectedPhoto && (
        <Overlay
          onClose={() => setSelectedPhoto(null)}
          labelledBy="cf-print-title"
          width="md"
          layer={60}
          sheet={false}
          backdropClassName="bg-black/80"
          panelClassName="bg-[#f7f5ed] rounded-sm border border-paper-faint text-paper-ink"
          bodyClassName="p-4 sm:p-5"
          testId="case-files-print"
        >
          <div className="aspect-square max-h-[60dvh] mx-auto bg-black rounded-sm overflow-hidden mb-3 flex items-center justify-center">
            {selectedPhoto.dataUrl ? (
              <img src={selectedPhoto.dataUrl} alt="Enlarged polaroid" className="w-full h-full object-cover" />
            ) : (
              <span className="font-mono text-sm text-faint">Undeveloped Silver Print</span>
            )}
          </div>
          <div className="flex items-center justify-between border-b border-paper-line pb-2 mb-2">
            <span className="font-mono text-xs font-bold text-paper-dim">
              {selectedPhoto.routeId} LINE // {selectedPhoto.stationName ? selectedPhoto.stationName.toUpperCase() : `STOP ${selectedPhoto.stop}`} // CAR {selectedPhoto.carIndex === 0 ? 'A' : selectedPhoto.carIndex === 1 ? 'B' : 'C'}
            </span>
            <span className="font-mono text-xs text-paper-dim">EXP {selectedPhoto.exposureQuality}%</span>
          </div>
          <h3 id="cf-print-title" className="font-bold text-base text-paper-ink">
            {selectedPhoto.hasAnomalyInFrustum ? selectedPhoto.anomalyName || 'Verified Anomaly Evidence' : 'Routine Commute'}
          </h3>
          <p className="text-xs text-paper-dim mt-1 leading-relaxed">
            {selectedPhoto.description || 'No unusual phenomena detected in frame.'}
          </p>
          <div className="mt-4 pt-2 border-t border-paper-line flex justify-end">
            <button
              autoFocus
              onClick={() => setSelectedPhoto(null)}
              className="tap px-3 py-1.5 bg-paper-ink text-cream text-xs font-bold rounded"
            >
              Close Print
            </button>
          </div>
        </Overlay>
      )}
      {/* Stop-grouped Service Notebook for an archived ride report (layer 60; Esc closes it first). */}
      {notebookReport && (
        <ServiceNotebook
          report={notebookReport}
          prints={allPhotos}
          engine={engine}
          onClose={() => setNotebookReport(null)}
        />
      )}
    </>
  );
};