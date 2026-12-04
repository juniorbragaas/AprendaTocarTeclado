import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioLines,
  CheckCircle2,
  Download,
  Drum,
  Guitar,
  LayoutGrid,
  Loader2,
  Mic,
  Piano,
  Sparkles,
  Video,
  Waypoints,
  X,
} from 'lucide-react';
import type { ParsedMidiSong, TrackMixerState } from '../types/midi';
import type { VisualizerMode } from '../utils/highwayProjection';
import { formatTime } from '../utils/midiLogic';
import {
  exportVisualizerToMp4,
  triggerMp4Download,
  type VideoExportProgress,
  type VideoExportResult,
} from '../utils/mp4VideoExporter';
import {
  VIDEO_EXPORT_DEFAULT_HEIGHT,
  VIDEO_EXPORT_DEFAULT_WIDTH,
  VIDEO_EXPORT_MIN_CLIP_SEC,
  VIDEO_EXPORT_MODELS,
  computeExportFramePlan,
  formatByteSize,
  normalizeExportTimeRange,
  parseTimeInputToSeconds,
} from '../utils/videoExportLogic';
import { BandStageVisualizer } from './BandStageVisualizer';
import { DrumKitVisualizer } from './DrumKitVisualizer';
import { HighwayVisualizer } from './HighwayVisualizer';
import { MusicalPathVisualizer } from './MusicalPathVisualizer';
import { PianistVisualizer } from './PianistVisualizer';
import { StringInstrumentVisualizer } from './StringInstrumentVisualizer';
import { VoiceVisualizer } from './VoiceVisualizer';

interface VideoExportModalProps {
  open: boolean;
  song: ParsedMidiSong;
  mixerMap: Record<string, TrackMixerState>;
  speed: number;
  transpose: number;
  defaultModel: VisualizerMode;
  pianoTrackIds: readonly string[];
  drumTrackIds: readonly string[];
  voiceTrackIds: readonly string[];
  guitarTrackIds: readonly string[];
  bassTrackIds: readonly string[];
  highwayTrackIds: readonly string[];
  pathTrackIds: readonly string[];
  onClose: () => void;
}

const NOOP = () => {};
const NOOP_STR = (_id: string) => {};
const NOOP_BOOL = (_all: boolean) => {};
const EMPTY_MANUAL_MIDIS: readonly number[] = [];

function ModelOptionIcon({ id }: { id: VisualizerMode }) {
  switch (id) {
    case 'piano':
      return <Piano className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'voice':
      return <Mic className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'drums':
      return <Drum className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'guitar':
      return <Guitar className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'bass':
      return <AudioLines className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'band':
      return <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'highway':
      return <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'path':
      return <Waypoints className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
}

export function VideoExportModal({
  open,
  song,
  mixerMap,
  speed,
  transpose,
  defaultModel,
  pianoTrackIds,
  drumTrackIds,
  voiceTrackIds,
  guitarTrackIds,
  bassTrackIds,
  highwayTrackIds,
  pathTrackIds,
  onClose,
}: VideoExportModalProps) {
  const [selectedModel, setSelectedModel] = useState<VisualizerMode>(defaultModel);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(song.duration);
  const [startInputText, setStartInputText] = useState(formatTime(0));
  const [endInputText, setEndInputText] = useState(formatTime(song.duration));

  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<VideoExportProgress | null>(null);
  const [result, setResult] = useState<VideoExportResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const exportSongTimeRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Sync defaults whenever the modal opens or song changes
  useEffect(() => {
    if (!open) return;
    const range = normalizeExportTimeRange(0, song.duration, song.duration);
    setSelectedModel(defaultModel);
    setStartSec(range.startSec);
    setEndSec(range.endSec);
    setStartInputText(formatTime(range.startSec));
    setEndInputText(formatTime(range.endSec));
    setProgress(null);
    setResult(null);
    setErrorMsg(null);
  }, [open, song.duration, defaultModel]);

  // Abort any in-flight export cleanly on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Close with Escape when not actively exporting
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isExporting, onClose]);

  const applyRange = useCallback(
    (nextStart: number, nextEnd: number) => {
      const normalized = normalizeExportTimeRange(nextStart, nextEnd, song.duration);
      setStartSec(normalized.startSec);
      setEndSec(normalized.endSec);
      setStartInputText(formatTime(normalized.startSec));
      setEndInputText(formatTime(normalized.endSec));
      setResult(null);
      setErrorMsg(null);
    },
    [song.duration]
  );

  const handleStartSliderChange = (val: number) => {
    const minSpan = Math.min(VIDEO_EXPORT_MIN_CLIP_SEC, song.duration);
    const clampedStart = Math.max(0, Math.min(val, song.duration - minSpan));
    const adjustedEnd = Math.max(endSec, clampedStart + minSpan);
    applyRange(clampedStart, adjustedEnd);
  };

  const handleEndSliderChange = (val: number) => {
    const minSpan = Math.min(VIDEO_EXPORT_MIN_CLIP_SEC, song.duration);
    const clampedEnd = Math.min(song.duration, Math.max(val, minSpan));
    const adjustedStart = Math.min(startSec, clampedEnd - minSpan);
    applyRange(adjustedStart, clampedEnd);
  };

  const commitStartText = () => {
    const parsed = parseTimeInputToSeconds(startInputText, song.duration);
    if (parsed === null) {
      setStartInputText(formatTime(startSec));
      return;
    }
    handleStartSliderChange(parsed);
  };

  const commitEndText = () => {
    const parsed = parseTimeInputToSeconds(endInputText, song.duration);
    if (parsed === null) {
      setEndInputText(formatTime(endSec));
      return;
    }
    handleEndSliderChange(parsed);
  };

  const plan = useMemo(
    () => computeExportFramePlan(startSec, endSec, song.duration, speed),
    [startSec, endSec, song.duration, speed]
  );

  const getExportSongTime = useCallback(() => exportSongTimeRef.current, []);

  // Wait two React/DOM ticks after mounting off-screen stage, then launch MP4 export
  const handleStartExport = useCallback(() => {
    if (isExporting || plan.totalFrames <= 0) return;
    setErrorMsg(null);
    setResult(null);
    setProgress({
      phase: 'audio',
      percent: 2,
      currentFrame: 0,
      totalFrames: plan.totalFrames,
      statusText: 'Preparando renderização offline...',
    });
    exportSongTimeRef.current = plan.startSec;
    setIsExporting(true);
  }, [isExporting, plan]);

  useEffect(() => {
    if (!isExporting) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    let cancelled = false;

    const run = async () => {
      // Allow the off-screen visualizer stage to mount and attach ResizeObserver
      await new Promise((r) => window.setTimeout(r, 90));
      if (cancelled || controller.signal.aborted) return;

      const stageEl = stageRef.current;
      if (!stageEl) {
        setErrorMsg('Não foi possível inicializar o palco de renderização.');
        setIsExporting(false);
        return;
      }

      try {
        const exportResult = await exportVisualizerToMp4({
          song,
          mixerMap,
          model: selectedModel,
          startSec,
          endSec,
          speed,
          transpose,
          stageElement: stageEl,
          setStageSongTime: (t) => {
            exportSongTimeRef.current = t;
          },
          onProgress: (p) => {
            if (!cancelled) setProgress(p);
          },
          signal: controller.signal,
        });

        if (cancelled) return;
        setResult(exportResult);
        triggerMp4Download(exportResult.blob, exportResult.filename);
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) {
          setProgress(null);
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Ocorreu um erro ao gerar o arquivo de vídeo MP4.';
        setErrorMsg(message);
        setProgress(null);
      } finally {
        if (!cancelled) {
          setIsExporting(false);
        }
        abortControllerRef.current = null;
      }
    };

    void run();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isExporting, song, mixerMap, selectedModel, startSec, endSec, speed, transpose]);

  const handleCancelOrClose = () => {
    if (isExporting) {
      abortControllerRef.current?.abort();
      setIsExporting(false);
      setProgress(null);
      return;
    }
    onClose();
  };

  if (!open) return null;

  const durationSafe = Math.max(0.5, song.duration);
  const startPct = Math.min(100, Math.max(0, (startSec / durationSafe) * 100));
  const endPct = Math.min(100, Math.max(startPct, (endSec / durationSafe) * 100));
  const selectedModelMeta = VIDEO_EXPORT_MODELS.find((m) => m.id === selectedModel);

  const renderCaptureStage = () => {
    switch (selectedModel) {
      case 'piano':
        return (
          <PianistVisualizer
            song={song}
            selectedTrackIds={pianoTrackIds}
            onToggleTrack={NOOP_STR}
            onSetAllTracks={NOOP_BOOL}
            currentTime={startSec}
            isPlaying
            transpose={transpose}
            getLiveSongTime={getExportSongTime}
            onLoadExample={NOOP}
            manualActiveMidis={EMPTY_MANUAL_MIDIS}
            embedded
          />
        );
      case 'voice':
        return (
          <VoiceVisualizer
            song={song}
            selectedTrackIds={voiceTrackIds}
            onToggleTrack={NOOP_STR}
            onSetAllTracks={NOOP_BOOL}
            currentTime={startSec}
            isPlaying
            transpose={transpose}
            getLiveSongTime={getExportSongTime}
            onLoadExample={NOOP}
            embedded
          />
        );
      case 'drums':
        return (
          <DrumKitVisualizer
            song={song}
            selectedTrackIds={drumTrackIds}
            onToggleTrack={NOOP_STR}
            onSetAllTracks={NOOP_BOOL}
            currentTime={startSec}
            isPlaying
            transpose={transpose}
            getLiveSongTime={getExportSongTime}
            onLoadExample={NOOP}
            embedded
          />
        );
      case 'guitar':
        return (
          <StringInstrumentVisualizer
            variant="guitar"
            song={song}
            selectedTrackIds={guitarTrackIds}
            onToggleTrack={NOOP_STR}
            onSetAllTracks={NOOP_BOOL}
            currentTime={startSec}
            isPlaying
            transpose={transpose}
            getLiveSongTime={getExportSongTime}
            onLoadExample={NOOP}
            embedded
          />
        );
      case 'bass':
        return (
          <StringInstrumentVisualizer
            variant="bass"
            song={song}
            selectedTrackIds={bassTrackIds}
            onToggleTrack={NOOP_STR}
            onSetAllTracks={NOOP_BOOL}
            currentTime={startSec}
            isPlaying
            transpose={transpose}
            getLiveSongTime={getExportSongTime}
            onLoadExample={NOOP}
            embedded
          />
        );
      case 'band':
        return (
          <BandStageVisualizer
            song={song}
            pianoTrackIds={pianoTrackIds}
            onTogglePianoTrack={NOOP_STR}
            onSetAllPianoTracks={NOOP_BOOL}
            manualActiveMidis={EMPTY_MANUAL_MIDIS}
            drumTrackIds={drumTrackIds}
            onToggleDrumTrack={NOOP_STR}
            onSetAllDrumTracks={NOOP_BOOL}
            voiceTrackIds={voiceTrackIds}
            onToggleVoiceTrack={NOOP_STR}
            onSetAllVoiceTracks={NOOP_BOOL}
            guitarTrackIds={guitarTrackIds}
            onToggleGuitarTrack={NOOP_STR}
            onSetAllGuitarTracks={NOOP_BOOL}
            bassTrackIds={bassTrackIds}
            onToggleBassTrack={NOOP_STR}
            onSetAllBassTracks={NOOP_BOOL}
            currentTime={startSec}
            isPlaying
            transpose={transpose}
            getLiveSongTime={getExportSongTime}
            onLoadExample={NOOP}
          />
        );
      case 'highway':
        return (
          <HighwayVisualizer
            song={song}
            selectedTrackIds={highwayTrackIds}
            onToggleTrack={NOOP_STR}
            onSetAllTracks={NOOP_BOOL}
            currentTime={startSec}
            isPlaying
            transpose={transpose}
            getLiveSongTime={getExportSongTime}
            onLoadExample={NOOP}
            embedded
          />
        );
      case 'path':
        return (
          <MusicalPathVisualizer
            song={song}
            selectedTrackIds={pathTrackIds}
            onToggleTrack={NOOP_STR}
            onSetAllTracks={NOOP_BOOL}
            currentTime={startSec}
            isPlaying
            transpose={transpose}
            getLiveSongTime={getExportSongTime}
            onLoadExample={NOOP}
            embedded
          />
        );
    }
  };

  return (
    <>
      {/* Modal Overlay */}
      <div
        className="fixed inset-0 z-50 bg-[#05070B]/80 backdrop-blur-xs flex items-center justify-center p-4"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && !isExporting) {
            onClose();
          }
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="video-export-title"
          data-testid="video-export-modal"
          className="w-full max-w-2xl rounded-xl border border-[#283144] bg-[#131720] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        >
          {/* Header */}
          <div className="shrink-0 px-5 py-4 border-b border-[#222938] bg-[#0F131B] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
                <Video className="w-4 h-4 text-amber-400" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2
                  id="video-export-title"
                  className="text-sm font-bold text-[#F3F5F8] truncate"
                >
                  Gravar vídeo MP4
                </h2>
                <p className="text-xs text-[#8E98AB] truncate">
                  {song.name} · Duração total {formatTime(song.duration)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCancelOrClose}
              aria-label={isExporting ? 'Cancelar gravação' : 'Fechar janela'}
              className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#8E98AB] hover:text-[#F3F5F8] hover:bg-[#1E2432] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto studio-scroll px-5 py-4 space-y-5">
            {/* Step 1: Select visual model */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-[#9AA4B8]">
                  1. Escolha o modelo para salvar
                </label>
                {selectedModelMeta && (
                  <span className="text-xs font-medium text-amber-400">
                    {selectedModelMeta.label}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {VIDEO_EXPORT_MODELS.map((option) => {
                  const isSelected = selectedModel === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      disabled={isExporting}
                      aria-pressed={isSelected}
                      data-testid={`export-model-${option.id}`}
                      onClick={() => {
                        setSelectedModel(option.id);
                        setResult(null);
                        setErrorMsg(null);
                      }}
                      className={`flex flex-col items-start gap-1 p-2.5 rounded-lg border text-left transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        isSelected
                          ? 'bg-amber-500/14 border-amber-400 text-[#F3F5F8]'
                          : 'bg-[#171C27] border-[#252D3F] text-[#B8C2D4] hover:bg-[#1D2331] hover:border-[#343F57]'
                      }`}
                    >
                      <span className={isSelected ? 'text-amber-400' : 'text-[#8E98AB]'}>
                        <ModelOptionIcon id={option.id} />
                      </span>
                      <span className="text-xs font-semibold leading-tight text-[#F3F5F8]">
                        {option.label}
                      </span>
                      <span className="text-[11px] leading-tight text-[#8E98AB] truncate w-full">
                        {option.subtitle}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Start and End Time Selection */}
            <div className="rounded-lg border border-[#232B3B] bg-[#0F131B] p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#9AA4B8]">
                  2. Intervalo de tempo da música
                </span>

                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => applyRange(0, song.duration)}
                    className="px-2 py-0.5 rounded bg-[#1A202D] hover:bg-[#242C3E] text-[#CBD3E1] border border-[#2B3448] disabled:opacity-45 transition-colors whitespace-nowrap"
                  >
                    Música inteira
                  </button>
                  {song.duration > 15 && (
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => applyRange(0, 15)}
                      className="px-2 py-0.5 rounded bg-[#1A202D] hover:bg-[#242C3E] text-[#CBD3E1] border border-[#2B3448] disabled:opacity-45 transition-colors whitespace-nowrap"
                    >
                      Primeiros 15s
                    </button>
                  )}
                  {song.duration > 30 && (
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => applyRange(0, 30)}
                      className="px-2 py-0.5 rounded bg-[#1A202D] hover:bg-[#242C3E] text-[#CBD3E1] border border-[#2B3448] disabled:opacity-45 transition-colors whitespace-nowrap"
                    >
                      Primeiros 30s
                    </button>
                  )}
                </div>
              </div>

              {/* Visual Timeline Highlight Bar */}
              <div className="space-y-1.5">
                <div className="relative h-2.5 rounded-full bg-[#1C2230] overflow-hidden border border-[#262F42]">
                  <div
                    className="absolute inset-y-0 bg-amber-500/85 rounded-full transition-all duration-100"
                    style={{
                      left: `${startPct}%`,
                      width: `${Math.max(1.5, endPct - startPct)}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#7C869B]">
                  <span>00:00</span>
                  <span className="text-[#CBD3E1]">
                    Trecho: {formatTime(startSec)} → {formatTime(endSec)}
                  </span>
                  <span>{formatTime(song.duration)}</span>
                </div>
              </div>

              {/* Start and End Sliders + Direct Time Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="export-start-input"
                      className="text-xs font-medium text-[#CBD3E1]"
                    >
                      Início
                    </label>
                    <input
                      id="export-start-input"
                      data-testid="export-start-input"
                      type="text"
                      disabled={isExporting}
                      value={startInputText}
                      onChange={(e) => setStartInputText(e.target.value)}
                      onBlur={commitStartText}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitStartText();
                      }}
                      aria-label="Tempo de início do vídeo (MM:SS)"
                      className="w-20 px-2 py-1 text-right font-mono text-xs tabular-nums text-[#F3F5F8] bg-[#161B26] border border-[#2C3548] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50"
                    />
                  </div>
                  <input
                    type="range"
                    aria-label="Ajustar tempo de início"
                    data-testid="export-start-slider"
                    min={0}
                    max={Math.max(0.5, song.duration - VIDEO_EXPORT_MIN_CLIP_SEC)}
                    step={0.5}
                    disabled={isExporting}
                    value={startSec}
                    onChange={(e) => handleStartSliderChange(Number(e.target.value))}
                    className="studio-slider w-full disabled:opacity-45"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="export-end-input"
                      className="text-xs font-medium text-[#CBD3E1]"
                    >
                      Fim
                    </label>
                    <input
                      id="export-end-input"
                      data-testid="export-end-input"
                      type="text"
                      disabled={isExporting}
                      value={endInputText}
                      onChange={(e) => setEndInputText(e.target.value)}
                      onBlur={commitEndText}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitEndText();
                      }}
                      aria-label="Tempo de fim do vídeo (MM:SS)"
                      className="w-20 px-2 py-1 text-right font-mono text-xs tabular-nums text-[#F3F5F8] bg-[#161B26] border border-[#2C3548] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50"
                    />
                  </div>
                  <input
                    type="range"
                    aria-label="Ajustar tempo de fim"
                    data-testid="export-end-slider"
                    min={Math.min(VIDEO_EXPORT_MIN_CLIP_SEC, song.duration)}
                    max={Math.max(0.5, song.duration)}
                    step={0.5}
                    disabled={isExporting}
                    value={endSec}
                    onChange={(e) => handleEndSliderChange(Number(e.target.value))}
                    className="studio-slider w-full disabled:opacity-45"
                  />
                </div>
              </div>

              <div className="pt-1 border-t border-[#1C2332] flex flex-wrap items-center justify-between gap-2 text-xs text-[#8E98AB] font-mono tabular-nums">
                <span data-testid="export-clip-duration">
                  Duração do vídeo: <strong className="text-[#EEF1F6]">{formatTime(plan.clipDurationSec)}</strong>
                </span>
                <span>
                  MP4 · 1280×720 · {plan.fps} fps · {speed.toFixed(2)}x
                </span>
              </div>
            </div>

            {/* Error Alert */}
            {errorMsg && (
              <div
                role="alert"
                data-testid="video-export-error"
                className="rounded-lg border border-rose-500/45 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200 flex items-center gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Progress Bar (Active Export or Completed Download) */}
            {(progress || result) && (
              <div
                data-testid="video-export-progress-panel"
                className={`rounded-lg border p-3.5 space-y-2 ${
                  result
                    ? 'border-emerald-500/40 bg-emerald-500/10'
                    : 'border-amber-500/35 bg-[#111622]'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    {result ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" aria-hidden="true" />
                    )}
                    <span className="text-xs font-medium text-[#EEF1F6] truncate">
                      {result
                        ? `Arquivo salvo: ${result.filename} (${formatByteSize(result.sizeBytes)})`
                        : progress?.statusText}
                    </span>
                  </div>
                  <span
                    data-testid="video-export-percent"
                    className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                      result ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {result ? '100%' : `${progress?.percent ?? 0}%`}
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-label="Progresso de salvamento do vídeo MP4"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={result ? 100 : (progress?.percent ?? 0)}
                  data-testid="video-export-progress"
                  className="h-2.5 w-full rounded-full bg-[#1E2536] overflow-hidden"
                >
                  <div
                    className={`h-full rounded-full transition-[width] duration-150 ${
                      result ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                    style={{ width: `${result ? 100 : (progress?.percent ?? 0)}%` }}
                  />
                </div>

                {result && (
                  <div className="pt-1 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-emerald-200/85">
                      O download do arquivo .mp4 foi iniciado automaticamente.
                    </span>
                    <button
                      type="button"
                      onClick={() => triggerMp4Download(result.blob, result.filename)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-emerald-200 bg-emerald-500/18 hover:bg-emerald-500/28 border border-emerald-500/40 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Baixar novamente</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="shrink-0 px-5 py-3.5 border-t border-[#222938] bg-[#0F131B] flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[#7C869B]">
              Geração offline com áudio sincronizado — não precisa estar tocando.
            </span>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCancelOrClose}
                className="px-3.5 py-2 text-xs font-medium text-[#CBD3E1] bg-[#1A202D] hover:bg-[#242C3D] border border-[#2C3548] rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                {isExporting ? 'Cancelar' : 'Fechar'}
              </button>

              <button
                type="button"
                data-testid="video-export-save-btn"
                disabled={isExporting || plan.totalFrames <= 0}
                onClick={handleStartExport}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0D0F13] bg-amber-500 hover:bg-amber-400 rounded-md disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                    <span>Salvando...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Salvar</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Off-screen deterministic 1280x720 HD capture stage (mounted only while exporting) */}
      {isExporting && (
        <div
          ref={stageRef}
          aria-hidden="true"
          data-testid="video-export-offscreen-stage"
          style={{
            position: 'fixed',
            left: '-10000px',
            top: '0px',
            width: `${VIDEO_EXPORT_DEFAULT_WIDTH}px`,
            height: `${VIDEO_EXPORT_DEFAULT_HEIGHT}px`,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            pointerEvents: 'none',
            backgroundColor: '#06080E',
          }}
        >
          {renderCaptureStage()}
        </div>
      )}
    </>
  );
}
