import {
  AudioLines,
  BookmarkPlus,
  Check,
  Drum,
  Eye,
  EyeOff,
  Guitar,
  LayoutGrid,
  Mic,
  Minus,
  Music2,
  Pause,
  Piano,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Waypoints,
} from 'lucide-react';
import type { ParsedMidiSong } from '../types/midi';
import type { VisualizerMode } from '../utils/highwayProjection';
import {
  MAX_SPEED,
  MAX_TRANSPOSE,
  MIN_SPEED,
  MIN_TRANSPOSE,
  computeEffectiveBpm,
  formatTime,
  formatToneShift,
  formatTransposeLabel,
} from '../utils/midiLogic';

interface TransportBarProps {
  song: ParsedMidiSong | null;
  isPlaying: boolean;
  currentTime: number;
  speed: number;
  transpose: number;
  justSaved: boolean;
  visualizerMode: VisualizerMode;
  instrumentsHidden: boolean;
  onPlayPause: () => void;
  onStop: () => void;
  onSeek: (timeSec: number) => void;
  onSpeedChange: (speed: number) => void;
  onTransposeChange: (semitones: number) => void;
  onLoadExample: () => void;
  onSaveToCollection: () => void;
  onVisualizerModeChange: (mode: VisualizerMode) => void;
  onToggleInstrumentsHidden: () => void;
}

export function TransportBar({
  song,
  isPlaying,
  currentTime,
  speed,
  transpose,
  justSaved,
  visualizerMode,
  instrumentsHidden,
  onPlayPause,
  onStop,
  onSeek,
  onSpeedChange,
  onTransposeChange,
  onLoadExample,
  onSaveToCollection,
  onVisualizerModeChange,
  onToggleInstrumentsHidden,
}: TransportBarProps) {
  const duration = song?.duration ?? 0;
  const effectiveBpm = computeEffectiveBpm(song?.baseBpm ?? 120, speed);
  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <section
      aria-label="Controles de reprodução, velocidade e tom"
      className="shrink-0 border-b border-[#242934] bg-[#151921] px-3 sm:px-6 py-2.5 space-y-2.5"
    >
      {/* Row 1: Song Title + 8-Model Selector + Hide Instruments + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 max-w-[190px] 2xl:max-w-none flex items-baseline gap-2 flex-wrap sm:flex-nowrap">
          <p className="text-sm font-semibold text-[#F3F5F8] truncate">
            {song ? song.name : 'Nenhum arquivo carregado'}
          </p>
          <span className="hidden 2xl:inline text-[#323A4A]" aria-hidden="true">·</span>
          <p className="text-xs text-[#8E98AB] font-mono tabular-nums truncate hidden 2xl:block">
            {song
              ? `${song.tracks.length} faixas · ${song.totalNotes} notas · ${song.baseBpm} BPM base`
              : 'Arraste um .mid ou carregue a música de exemplo'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {/* Visualization Model Selector (Default: Piano) */}
          <div
            role="group"
            aria-label="Seletor de modelo visual"
            className="inline-flex items-center gap-0.5 p-0.5 rounded-md bg-[#11141A] border border-[#262D3B] shrink-0"
          >
            <button
              type="button"
              aria-pressed={visualizerMode === 'piano'}
              onClick={() => onVisualizerModeChange('piano')}
              className={`inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                visualizerMode === 'piano'
                  ? 'bg-amber-500 text-[#0D0F13] font-semibold'
                  : 'text-[#9AA4B8] hover:text-[#F3F5F8]'
              }`}
            >
              <Piano className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Piano</span>
            </button>

            <button
              type="button"
              aria-pressed={visualizerMode === 'highway'}
              onClick={() => onVisualizerModeChange('highway')}
              className={`inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                visualizerMode === 'highway'
                  ? 'bg-amber-500 text-[#0D0F13] font-semibold'
                  : 'text-[#9AA4B8] hover:text-[#F3F5F8]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Pista 3D</span>
            </button>

            <button
              type="button"
              aria-pressed={visualizerMode === 'path'}
              onClick={() => onVisualizerModeChange('path')}
              className={`inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                visualizerMode === 'path'
                  ? 'bg-amber-500 text-[#0D0F13] font-semibold'
                  : 'text-[#9AA4B8] hover:text-[#F3F5F8]'
              }`}
            >
              <Waypoints className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Caminho Musical</span>
            </button>

            <button
              type="button"
              aria-pressed={visualizerMode === 'drums'}
              onClick={() => onVisualizerModeChange('drums')}
              className={`inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                visualizerMode === 'drums'
                  ? 'bg-amber-500 text-[#0D0F13] font-semibold'
                  : 'text-[#9AA4B8] hover:text-[#F3F5F8]'
              }`}
            >
              <Drum className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Toque de Bateria</span>
            </button>

            <button
              type="button"
              aria-pressed={visualizerMode === 'voice'}
              onClick={() => onVisualizerModeChange('voice')}
              className={`inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                visualizerMode === 'voice'
                  ? 'bg-amber-500 text-[#0D0F13] font-semibold'
                  : 'text-[#9AA4B8] hover:text-[#F3F5F8]'
              }`}
            >
              <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Voz</span>
            </button>

            <button
              type="button"
              aria-pressed={visualizerMode === 'guitar'}
              onClick={() => onVisualizerModeChange('guitar')}
              className={`inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                visualizerMode === 'guitar'
                  ? 'bg-amber-500 text-[#0D0F13] font-semibold'
                  : 'text-[#9AA4B8] hover:text-[#F3F5F8]'
              }`}
            >
              <Guitar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Guitarra</span>
            </button>

            <button
              type="button"
              aria-pressed={visualizerMode === 'bass'}
              onClick={() => onVisualizerModeChange('bass')}
              className={`inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                visualizerMode === 'bass'
                  ? 'bg-amber-500 text-[#0D0F13] font-semibold'
                  : 'text-[#9AA4B8] hover:text-[#F3F5F8]'
              }`}
            >
              <AudioLines className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Baixo</span>
            </button>

            <button
              type="button"
              aria-pressed={visualizerMode === 'band'}
              onClick={() => onVisualizerModeChange('band')}
              className={`inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                visualizerMode === 'band'
                  ? 'bg-amber-500 text-[#0D0F13] font-semibold'
                  : 'text-[#9AA4B8] hover:text-[#F3F5F8]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Banda</span>
            </button>
          </div>

          {/* Hide / Show Instruments Mixer Button (hidden in Banda full-screen 3x3 mode) */}
          {visualizerMode !== 'band' && (
            <button
              type="button"
              aria-pressed={instrumentsHidden}
              onClick={onToggleInstrumentsHidden}
              title={
                instrumentsHidden
                  ? 'Mostrar painel de canais e instrumentos'
                  : 'Ocultar painel de instrumentos para ampliar a visualização'
              }
              className={`inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                instrumentsHidden
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/45 hover:bg-amber-500/20'
                  : 'bg-[#1F2531] hover:bg-[#2A3140] text-[#D5DBE6] border-[#2E3545]'
              }`}
            >
              {instrumentsHidden ? (
                <>
                  <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden 2xl:inline">Mostrar Instrumentos</span>
                  <span className="2xl:hidden">Instrumentos</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-[#9AA4B8] shrink-0" aria-hidden="true" />
                  <span className="hidden 2xl:inline">Ocultar Instrumentos</span>
                  <span className="2xl:hidden">Ocultar</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onLoadExample}
            title="Carregar arranjo MIDI multi-instrumento de exemplo"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#D5DBE6] bg-[#1F2531] hover:bg-[#2A3140] border border-[#2E3545] rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <Music2 className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="hidden 2xl:inline">Carregar Exemplo</span>
            <span className="2xl:hidden">Exemplo</span>
          </button>

          <button
            type="button"
            onClick={onSaveToCollection}
            disabled={!song}
            aria-label="Salvar na Coleção"
            title="Salvar arquivo MIDI e ajustes na Minha Coleção"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-40 disabled:cursor-not-allowed ${
              justSaved
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : 'bg-[#1F2531] hover:bg-[#2A3140] text-[#D5DBE6] border-[#2E3545]'
            }`}
          >
            {justSaved ? (
              <>
                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Salvo</span>
              </>
            ) : (
              <>
                <BookmarkPlus className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                <span className="hidden 2xl:inline">Salvar na Coleção</span>
                <span className="2xl:hidden">Salvar</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Row 2: Play/Pause/Stop + Timeline + Speed + Half-Tone Transpose */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 lg:gap-5">
        {/* Transport + Timeline */}
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onPlayPause}
              disabled={!song}
              aria-label={isPlaying ? 'Pausar reprodução' : 'Iniciar reprodução'}
              className="w-9 h-9 inline-flex items-center justify-center rounded-md bg-amber-500 hover:bg-amber-400 text-[#0D0F13] disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onStop}
              disabled={!song}
              aria-label="Parar reprodução"
              className="w-9 h-9 inline-flex items-center justify-center rounded-md bg-[#1F2531] hover:bg-[#2A3140] text-[#D5DBE6] border border-[#2E3545] disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <span
              data-testid="current-time"
              className="font-mono text-xs tabular-nums text-[#EEF1F6] w-11 text-right shrink-0"
            >
              {formatTime(currentTime)}
            </span>

            <div className="relative flex-1 flex items-center h-6 min-w-0">
              <div
                className="pointer-events-none absolute inset-x-0 h-[5px] rounded-full bg-[#262B36] overflow-hidden"
                aria-hidden="true"
              >
                <div
                  className="h-full bg-amber-500 transition-[width] duration-75"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <input
                type="range"
                aria-label="Linha do tempo da música"
                min={0}
                max={duration || 1}
                step={0.05}
                value={Math.min(currentTime, duration || 0)}
                disabled={!song}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="studio-slider relative z-10 w-full min-w-0 disabled:opacity-40"
              />
            </div>

            <span
              data-testid="total-duration"
              className="font-mono text-xs tabular-nums text-[#8E98AB] w-11 shrink-0"
            >
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* Speed (0.25x - 2.0x + BPM) and Half-Tone Transpose (-12 to +12 semitones in ½ tom steps) */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3 shrink-0">
          {/* Speed Control */}
          <div className="flex items-center gap-2 bg-[#11141A] border border-[#242934] rounded-md px-2.5 py-1.5">
            <span className="text-xs text-[#8E98AB] whitespace-nowrap">Velocidade</span>

            <button
              type="button"
              onClick={() => onSpeedChange(Math.max(MIN_SPEED, Number((speed - 0.1).toFixed(2))))}
              disabled={speed <= MIN_SPEED}
              aria-label="Diminuir velocidade"
              className="w-6 h-6 inline-flex items-center justify-center rounded bg-[#1F2531] hover:bg-[#2A3140] text-[#D5DBE6] disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <Minus className="w-3 h-3" aria-hidden="true" />
            </button>

            <input
              type="range"
              aria-label="Ajuste de velocidade"
              min={MIN_SPEED}
              max={MAX_SPEED}
              step={0.05}
              value={speed}
              onChange={(e) => onSpeedChange(Number(e.target.value))}
              className="studio-slider min-w-0 w-20 sm:w-24"
            />

            <button
              type="button"
              onClick={() => onSpeedChange(Math.min(MAX_SPEED, Number((speed + 0.1).toFixed(2))))}
              disabled={speed >= MAX_SPEED}
              aria-label="Aumentar velocidade"
              className="w-6 h-6 inline-flex items-center justify-center rounded bg-[#1F2531] hover:bg-[#2A3140] text-[#D5DBE6] disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
            </button>

            <div className="flex items-baseline gap-1.5 pl-1.5 border-l border-[#242934] font-mono tabular-nums whitespace-nowrap">
              <span data-testid="speed-value" className="text-xs font-semibold text-[#F3F5F8] w-10 text-right">
                {speed.toFixed(2)}x
              </span>
              <span data-testid="bpm-value" className="text-[11px] text-[#8E98AB]">
                {effectiveBpm} BPM
              </span>
            </div>
          </div>

          {/* Transpose Control (explicit -½ tom / +½ tom steps) */}
          <div className="flex items-center gap-1.5 bg-[#11141A] border border-[#242934] rounded-md px-2.5 py-1.5">
            <span className="text-xs text-[#8E98AB] whitespace-nowrap mr-0.5">Tom</span>

            <button
              type="button"
              onClick={() => onTransposeChange(transpose - 1)}
              disabled={transpose <= MIN_TRANSPOSE}
              aria-label="Diminuir meio tom (-1/2 tom)"
              title="Diminuir 1/2 tom (1 semitom)"
              className="px-2 h-6 inline-flex items-center justify-center rounded bg-[#1F2531] hover:bg-[#2A3140] text-[#EEF1F6] font-mono text-[11px] font-medium disabled:opacity-35 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              -½ tom
            </button>

            <div
              data-testid="transpose-value"
              className="flex items-baseline justify-center gap-1 min-w-[82px] text-center font-mono tabular-nums whitespace-nowrap"
            >
              <span
                className={`text-xs font-semibold ${
                  transpose === 0 ? 'text-[#EEF1F6]' : 'text-amber-400'
                }`}
              >
                {formatToneShift(transpose)}
              </span>
              {transpose !== 0 && (
                <span className="text-[10px] text-[#8E98AB]">
                  ({formatTransposeLabel(transpose)})
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => onTransposeChange(transpose + 1)}
              disabled={transpose >= MAX_TRANSPOSE}
              aria-label="Aumentar meio tom (+1/2 tom)"
              title="Aumentar 1/2 tom (1 semitom)"
              className="px-2 h-6 inline-flex items-center justify-center rounded bg-[#1F2531] hover:bg-[#2A3140] text-[#EEF1F6] font-mono text-[11px] font-medium disabled:opacity-35 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              +½ tom
            </button>

            {transpose !== 0 && (
              <button
                type="button"
                onClick={() => onTransposeChange(0)}
                aria-label="Restaurar tom original"
                title="Voltar ao tom original (0)"
                className="w-6 h-6 inline-flex items-center justify-center rounded text-[#8E98AB] hover:text-[#F3F5F8] hover:bg-[#1F2531] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
