import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  AudioLines,
  Drum,
  GripVertical,
  Guitar,
  LayoutGrid,
  Mic,
  Music2,
  Piano,
  RotateCcw,
  X,
} from 'lucide-react';
import type { ParsedMidiSong } from '../types/midi';
import {
  BAND_INSTRUMENT_META,
  createDefaultBandGrid,
  getRowColFromSlotIndex,
  isDefaultBandGrid,
  moveBandSlot,
  sanitizeBandGrid,
  type BandGridSlots,
  type BandInstrumentId,
} from '../utils/bandLayoutLogic';
import { DrumKitVisualizer } from './DrumKitVisualizer';
import { MultiChannelSelector } from './MultiChannelSelector';
import { PianistVisualizer } from './PianistVisualizer';
import { StringInstrumentVisualizer } from './StringInstrumentVisualizer';
import { VoiceVisualizer } from './VoiceVisualizer';

const BAND_LAYOUT_STORAGE_KEY = 'midi-studio-band-grid-v1';
const BAND_DRAG_MIME = 'application/x-midi-band-slot';

interface BandStageVisualizerProps {
  song: ParsedMidiSong | null;
  pianoTrackIds: readonly string[];
  onTogglePianoTrack: (trackId: string) => void;
  onSetAllPianoTracks: (selectAll: boolean) => void;
  manualActiveMidis: readonly number[];
  drumTrackIds: readonly string[];
  onToggleDrumTrack: (trackId: string) => void;
  onSetAllDrumTracks: (selectAll: boolean) => void;
  voiceTrackIds: readonly string[];
  onToggleVoiceTrack: (trackId: string) => void;
  onSetAllVoiceTracks: (selectAll: boolean) => void;
  guitarTrackIds: readonly string[];
  onToggleGuitarTrack: (trackId: string) => void;
  onSetAllGuitarTracks: (selectAll: boolean) => void;
  bassTrackIds: readonly string[];
  onToggleBassTrack: (trackId: string) => void;
  onSetAllBassTracks: (selectAll: boolean) => void;
  currentTime: number;
  isPlaying: boolean;
  transpose: number;
  getLiveSongTime: () => number;
  onLoadExample: () => void;
}

function loadInitialBandGrid(): BandGridSlots {
  try {
    const raw = window.localStorage.getItem(BAND_LAYOUT_STORAGE_KEY);
    if (!raw) return createDefaultBandGrid();
    return sanitizeBandGrid(JSON.parse(raw));
  } catch {
    return createDefaultBandGrid();
  }
}

function InstrumentGlyph({ id }: { id: BandInstrumentId }) {
  switch (id) {
    case 'piano':
      return <Piano className="w-3 h-3 shrink-0" aria-hidden="true" />;
    case 'drums':
      return <Drum className="w-3 h-3 shrink-0" aria-hidden="true" />;
    case 'voice':
      return <Mic className="w-3 h-3 shrink-0" aria-hidden="true" />;
    case 'guitar':
      return <Guitar className="w-3 h-3 shrink-0" aria-hidden="true" />;
    case 'bass':
      return <AudioLines className="w-3 h-3 shrink-0" aria-hidden="true" />;
  }
}

export function BandStageVisualizer({
  song,
  pianoTrackIds,
  onTogglePianoTrack,
  onSetAllPianoTracks,
  manualActiveMidis,
  drumTrackIds,
  onToggleDrumTrack,
  onSetAllDrumTracks,
  voiceTrackIds,
  onToggleVoiceTrack,
  onSetAllVoiceTracks,
  guitarTrackIds,
  onToggleGuitarTrack,
  onSetAllGuitarTracks,
  bassTrackIds,
  onToggleBassTrack,
  onSetAllBassTracks,
  currentTime,
  isPlaying,
  transpose,
  getLiveSongTime,
  onLoadExample,
}: BandStageVisualizerProps) {
  const [slots, setSlots] = useState<BandGridSlots>(loadInitialBandGrid);
  const [draggingFromIndex, setDraggingFromIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [movingFromIndex, setMovingFromIndex] = useState<number | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(BAND_LAYOUT_STORAGE_KEY, JSON.stringify(slots));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [slots]);

  // Allow Escape key to cancel click-to-move selection
  useEffect(() => {
    if (movingFromIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMovingFromIndex(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [movingFromIndex]);

  const isDefault = isDefaultBandGrid(slots);
  const movingInstrument = movingFromIndex !== null ? slots[movingFromIndex] : null;
  const movingCoords =
    movingFromIndex !== null ? getRowColFromSlotIndex(movingFromIndex) : null;

  const handleCommitMove = (fromIndex: number, toIndex: number) => {
    setSlots((prev) => moveBandSlot(prev, fromIndex, toIndex));
    setMovingFromIndex(null);
    setDraggingFromIndex(null);
    setDragOverIndex(null);
  };

  const handleResetLayout = () => {
    setSlots(createDefaultBandGrid());
    setMovingFromIndex(null);
    setDraggingFromIndex(null);
    setDragOverIndex(null);
  };

  const getTrackControl = (id: BandInstrumentId) => {
    switch (id) {
      case 'piano':
        return {
          selectedIds: pianoTrackIds,
          onToggle: onTogglePianoTrack,
          onSetAll: onSetAllPianoTracks,
        };
      case 'drums':
        return {
          selectedIds: drumTrackIds,
          onToggle: onToggleDrumTrack,
          onSetAll: onSetAllDrumTracks,
        };
      case 'voice':
        return {
          selectedIds: voiceTrackIds,
          onToggle: onToggleVoiceTrack,
          onSetAll: onSetAllVoiceTracks,
        };
      case 'guitar':
        return {
          selectedIds: guitarTrackIds,
          onToggle: onToggleGuitarTrack,
          onSetAll: onSetAllGuitarTracks,
        };
      case 'bass':
        return {
          selectedIds: bassTrackIds,
          onToggle: onToggleBassTrack,
          onSetAll: onSetAllBassTracks,
        };
      default:
        return null;
    }
  };

  const renderInstrumentBody = (id: BandInstrumentId) => {
    switch (id) {
      case 'piano':
        return (
          <PianistVisualizer
            song={song}
            selectedTrackIds={pianoTrackIds}
            onToggleTrack={onTogglePianoTrack}
            onSetAllTracks={onSetAllPianoTracks}
            currentTime={currentTime}
            isPlaying={isPlaying}
            transpose={transpose}
            getLiveSongTime={getLiveSongTime}
            onLoadExample={onLoadExample}
            manualActiveMidis={manualActiveMidis}
            embedded
          />
        );
      case 'drums':
        return (
          <DrumKitVisualizer
            song={song}
            selectedTrackIds={drumTrackIds}
            onToggleTrack={onToggleDrumTrack}
            onSetAllTracks={onSetAllDrumTracks}
            currentTime={currentTime}
            isPlaying={isPlaying}
            transpose={transpose}
            getLiveSongTime={getLiveSongTime}
            onLoadExample={onLoadExample}
            embedded
          />
        );
      case 'voice':
        return (
          <VoiceVisualizer
            song={song}
            selectedTrackIds={voiceTrackIds}
            onToggleTrack={onToggleVoiceTrack}
            onSetAllTracks={onSetAllVoiceTracks}
            currentTime={currentTime}
            isPlaying={isPlaying}
            transpose={transpose}
            getLiveSongTime={getLiveSongTime}
            onLoadExample={onLoadExample}
            embedded
          />
        );
      case 'guitar':
        return (
          <StringInstrumentVisualizer
            variant="guitar"
            song={song}
            selectedTrackIds={guitarTrackIds}
            onToggleTrack={onToggleGuitarTrack}
            onSetAllTracks={onSetAllGuitarTracks}
            currentTime={currentTime}
            isPlaying={isPlaying}
            transpose={transpose}
            getLiveSongTime={getLiveSongTime}
            onLoadExample={onLoadExample}
            embedded
          />
        );
      case 'bass':
        return (
          <StringInstrumentVisualizer
            variant="bass"
            song={song}
            selectedTrackIds={bassTrackIds}
            onToggleTrack={onToggleBassTrack}
            onSetAllTracks={onSetAllBassTracks}
            currentTime={currentTime}
            isPlaying={isPlaying}
            transpose={transpose}
            getLiveSongTime={getLiveSongTime}
            onLoadExample={onLoadExample}
            embedded
          />
        );
    }
  };

  return (
    <section
      aria-label="Palco Banda em grade 3 linhas por 3 colunas"
      data-testid="band-stage-section"
      className="flex-1 min-h-0 w-full flex flex-col bg-[#06080E] border-t border-[#242934] overflow-hidden"
    >
      {/* Ultra-compact Stage Control Strip */}
      <div className="shrink-0 h-8 px-3 border-b border-[#1B2130] bg-[#0B0D14] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <LayoutGrid className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#EEF1F6] whitespace-nowrap">
            Banda · Grade 3×3
          </span>
          <span className="text-[#2E3545] hidden sm:inline" aria-hidden="true">·</span>
          {movingInstrument && movingCoords ? (
            <span className="text-xs text-amber-300 font-medium truncate">
              Movendo {BAND_INSTRUMENT_META[movingInstrument].label} (L{movingCoords.row}·C{movingCoords.col}) — clique em qualquer célula para mover ou trocar
            </span>
          ) : (
            <span className="text-xs text-[#8E98AB] hidden sm:inline truncate">
              Arraste um bloco ou clique em Mover para reposicionar qualquer instrumento na grade
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {movingFromIndex !== null && (
            <button
              type="button"
              onClick={() => setMovingFromIndex(null)}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/45 rounded transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <X className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Cancelar</span>
            </button>
          )}

          {!song && (
            <button
              type="button"
              onClick={onLoadExample}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-[#0D0F13] bg-amber-500 hover:bg-amber-400 rounded transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <Music2 className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Carregar Exemplo</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleResetLayout}
            disabled={isDefault}
            title="Restaurar posições iniciais (Piano L1C1, Guitarra L1C3, Voz L2C2, Bateria L3C1, Baixo L3C3)"
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#CBD3E1] bg-[#161B26] hover:bg-[#1E2534] border border-[#283144] rounded transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Restaurar posições</span>
          </button>
        </div>
      </div>

      {/* Full-Screen 3 Rows x 3 Columns Interactive Band Grid */}
      <div
        data-testid="band-grid"
        className="flex-1 min-h-0 w-full grid grid-cols-3 grid-rows-3 gap-1.5 p-1.5 bg-[#05070C]"
      >
        {slots.map((instrumentId, slotIndex) => {
          const { row, col } = getRowColFromSlotIndex(slotIndex);
          const isMovingSource = movingFromIndex === slotIndex;
          const isDraggingSource = draggingFromIndex === slotIndex;
          const isDropHovered =
            dragOverIndex === slotIndex &&
            draggingFromIndex !== null &&
            draggingFromIndex !== slotIndex;
          const isMoveTarget =
            movingFromIndex !== null && movingFromIndex !== slotIndex;

          const handleDragOver = (e: React.DragEvent) => {
            if (!e.dataTransfer.types.includes(BAND_DRAG_MIME) && draggingFromIndex === null) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'move';
            if (dragOverIndex !== slotIndex) {
              setDragOverIndex(slotIndex);
            }
          };

          const handleDragLeave = (e: React.DragEvent) => {
            if (dragOverIndex === slotIndex && !e.currentTarget.contains(e.relatedTarget as Node)) {
              setDragOverIndex(null);
            }
          };

          const handleDrop = (e: React.DragEvent) => {
            const rawIdx = e.dataTransfer.getData(BAND_DRAG_MIME);
            const sourceIdx =
              rawIdx !== '' ? Number.parseInt(rawIdx, 10) : draggingFromIndex;
            if (sourceIdx === null || Number.isNaN(sourceIdx)) return;
            e.preventDefault();
            e.stopPropagation();
            handleCommitMove(sourceIdx, slotIndex);
          };

          // Empty Grid Cell
          if (!instrumentId) {
            return (
              <div
                key={`slot-${slotIndex}`}
                data-testid={`band-cell-${slotIndex}`}
                data-row={row}
                data-col={col}
                data-instrument="empty"
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`relative min-h-0 min-w-0 rounded-md border border-dashed flex flex-col items-center justify-center transition-colors overflow-hidden ${
                  isDropHovered
                    ? 'border-amber-400 bg-amber-500/12'
                    : isMoveTarget
                      ? 'border-amber-500/60 bg-amber-500/6 hover:bg-amber-500/14'
                      : 'border-[#1C2333] bg-[#080B12]/75'
                }`}
              >
                {isMoveTarget && movingInstrument ? (
                  <button
                    type="button"
                    aria-label={`Mover ${BAND_INSTRUMENT_META[movingInstrument].label} para linha ${row} coluna ${col}`}
                    onClick={() => handleCommitMove(movingFromIndex, slotIndex)}
                    className="w-full h-full flex flex-col items-center justify-center gap-1 p-2 text-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-400"
                  >
                    <ArrowLeftRight className="w-4 h-4 text-amber-400" aria-hidden="true" />
                    <span className="text-xs font-semibold text-amber-300">
                      Mover {BAND_INSTRUMENT_META[movingInstrument].label} para cá
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-[#8E98AB]">
                      Linha {row} · Coluna {col}
                    </span>
                  </button>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-0.5 select-none pointer-events-none px-2 text-center">
                    <span className="font-mono text-[11px] tabular-nums font-medium text-[#3D475C]">
                      L{row} · C{col}
                    </span>
                    <span className="text-[10px] text-[#2F374A]">
                      {isDropHovered ? 'Soltar instrumento aqui' : 'Espaço livre'}
                    </span>
                  </div>
                )}
              </div>
            );
          }

          // Occupied Instrument Cell
          const meta = BAND_INSTRUMENT_META[instrumentId];
          const trackCtrl = getTrackControl(instrumentId);

          return (
            <div
              key={`slot-${slotIndex}`}
              data-testid={`band-cell-${slotIndex}`}
              data-row={row}
              data-col={col}
              data-instrument={instrumentId}
              draggable
              onDragStart={(e) => {
                // Avoid starting drag when interacting with piano keys or channel selectors
                const target = e.target as HTMLElement | null;
                if (
                  target?.closest('select') ||
                  target?.closest('[data-channel-selector]') ||
                  target?.closest('[data-testid="piano-keys-container"]')
                ) {
                  e.preventDefault();
                  return;
                }
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData(BAND_DRAG_MIME, String(slotIndex));
                setDraggingFromIndex(slotIndex);
                setMovingFromIndex(null);
              }}
              onDragEnd={() => {
                setDraggingFromIndex(null);
                setDragOverIndex(null);
              }}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`relative min-h-0 min-w-0 rounded-md border flex flex-col bg-[#090B11] transition-colors ${
                isMovingSource
                  ? 'border-amber-400 ring-1 ring-amber-400/70'
                  : isDropHovered
                    ? 'border-amber-400 ring-1 ring-amber-400/60'
                    : isDraggingSource
                      ? 'border-amber-500/50 opacity-75'
                      : 'border-[#202736]'
              }`}
            >
              {/* Compact Tile Micro-Header (Drag Handle + Title + Multi-Channel Picker + Move Button) */}
              <div className="shrink-0 h-7 px-2 rounded-t-md bg-[#0D1018] border-b border-[#1A202D] flex items-center justify-between gap-1.5 cursor-grab active:cursor-grabbing select-none">
                <div className="flex items-center gap-1.5 min-w-0">
                  <GripVertical className="w-3 h-3 text-[#5A657A] shrink-0" aria-hidden="true" />
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{ backgroundColor: meta.accentColor }}
                    aria-hidden="true"
                  />
                  <span className="text-[#CBD3E1] shrink-0">
                    <InstrumentGlyph id={instrumentId} />
                  </span>
                  <span className="text-[11px] font-semibold text-[#EEF1F6] whitespace-nowrap">
                    {meta.label}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[#677389] whitespace-nowrap">
                    L{row}·C{col}
                  </span>
                </div>

                <div className="flex items-center gap-1 min-w-0 shrink-0">
                  {trackCtrl && song && song.tracks.length > 0 && (
                    <MultiChannelSelector
                      id={`band-${instrumentId}-channel-select`}
                      ariaLabel={`Canais do instrumento ${meta.label} no palco Banda`}
                      tracks={song.tracks}
                      selectedTrackIds={trackCtrl.selectedIds}
                      onToggleTrack={trackCtrl.onToggle}
                      onSetAllTracks={trackCtrl.onSetAll}
                      compact
                      align={col === 1 ? 'left' : 'right'}
                      placement={row === 3 ? 'top' : 'bottom'}
                    />
                  )}

                  <button
                    type="button"
                    aria-pressed={isMovingSource}
                    aria-label={`Mover ${meta.label} da linha ${row} coluna ${col}`}
                    onClick={() =>
                      setMovingFromIndex((prev) => (prev === slotIndex ? null : slotIndex))
                    }
                    className={`inline-flex items-center gap-1 h-5 px-1.5 text-[10px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-400 ${
                      isMovingSource
                        ? 'bg-amber-500 text-[#0D0F13] border-amber-400 font-semibold'
                        : 'bg-[#161B26] hover:bg-[#202838] text-[#B7C1D4] border-[#283144]'
                    }`}
                  >
                    <ArrowLeftRight className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                    <span>{isMovingSource ? 'Movendo' : 'Mover'}</span>
                  </button>
                </div>
              </div>

              {/* Embedded Live Visualizer Surface */}
              <div className="relative flex-1 min-h-0 w-full flex flex-col overflow-hidden rounded-b-md">
                {renderInstrumentBody(instrumentId)}

                {/* Accessible Swap Target Overlay when another tile is being moved */}
                {isMoveTarget && movingInstrument && (
                  <button
                    type="button"
                    aria-label={`Trocar ${BAND_INSTRUMENT_META[movingInstrument].label} com ${meta.label} na linha ${row} coluna ${col}`}
                    onClick={() => handleCommitMove(movingFromIndex, slotIndex)}
                    className="absolute inset-0 z-30 bg-[#080B12]/72 hover:bg-amber-500/20 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1 p-2 text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-400"
                  >
                    <ArrowLeftRight className="w-4 h-4 text-amber-400" aria-hidden="true" />
                    <span className="text-xs font-semibold text-amber-200">
                      Trocar com {meta.label}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-[#CBD3E1]">
                      L{row} · C{col}
                    </span>
                  </button>
                )}

                {/* Drag-over highlight scrim */}
                {isDropHovered && (
                  <div className="pointer-events-none absolute inset-0 z-30 bg-amber-500/18 border-2 border-dashed border-amber-400 flex items-center justify-center">
                    <span className="px-2.5 py-1 rounded bg-[#0A0D14]/90 border border-amber-400/60 text-xs font-semibold text-amber-200">
                      Trocar com {meta.label}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
