import { Eye, EyeOff, FileAudio, Music2, RotateCcw, Upload, Volume2, VolumeX } from 'lucide-react';
import type { MidiTrackData, ParsedMidiSong, TrackMixerState } from '../types/midi';
import { GM_INSTRUMENT_GROUPS } from '../utils/generalMidi';
import { isTrackAudible } from '../utils/midiLogic';

interface TrackMixerProps {
  song: ParsedMidiSong | null;
  mixerMap: Record<string, TrackMixerState>;
  activeTrackIds: Set<string>;
  isDragOver: boolean;
  onImportClick: () => void;
  onLoadExample: () => void;
  onToggleMute: (trackId: string) => void;
  onToggleSolo: (trackId: string) => void;
  onTogglePianoVisible: (trackId: string) => void;
  onVolumeChange: (trackId: string, volume: number) => void;
  onInstrumentChange: (trackId: string, programNumber: number, isPercussion: boolean) => void;
  onSetAllPianoVisible: (visible: boolean) => void;
}

export function TrackMixer({
  song,
  mixerMap,
  activeTrackIds,
  isDragOver,
  onImportClick,
  onLoadExample,
  onToggleMute,
  onToggleSolo,
  onTogglePianoVisible,
  onVolumeChange,
  onInstrumentChange,
  onSetAllPianoVisible,
}: TrackMixerProps) {
  if (!song) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-6 overflow-y-auto studio-scroll">
        <div
          className={`w-full max-w-2xl rounded-xl border border-dashed transition-colors p-6 sm:p-10 text-center ${
            isDragOver
              ? 'border-amber-400 bg-amber-500/10'
              : 'border-[#2B3240] bg-[#13171F]'
          }`}
        >
          <div className="mx-auto w-12 h-12 rounded-lg bg-[#1D222D] border border-[#2B3240] flex items-center justify-center mb-4">
            <FileAudio className="w-6 h-6 text-amber-400" aria-hidden="true" />
          </div>

          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F3F5F8] text-balance">
            Arraste um arquivo MIDI para começar
          </h1>
          <p className="mt-2 text-sm text-[#9AA4B8] max-w-md mx-auto leading-relaxed">
            Separe automaticamente canais e instrumentos General MIDI, ajuste tom e velocidade em tempo real e acompanhe cada nota no teclado de 5 oitavas abaixo.
          </p>

          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={onLoadExample}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#0D0F13] bg-amber-500 hover:bg-amber-400 active:scale-[0.98] rounded-md transition-all whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <Music2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Carregar Música Exemplo</span>
            </button>

            <button
              type="button"
              onClick={onImportClick}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-[#EEF1F6] bg-[#1F2531] hover:bg-[#2A3140] border border-[#2E3545] rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Selecionar arquivo .mid</span>
            </button>
          </div>

          <p className="mt-5 text-xs text-[#6E788C]">
            Formatos suportados: .mid e .midi · Você também pode tocar o piano abaixo usando o mouse ou o teclado do computador.
          </p>
        </div>
      </div>
    );
  }

  const visibleCount = song.tracks.filter((t) => mixerMap[t.id]?.visibleOnPiano).length;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0D0F13]">
      {/* Mixer sub-header */}
      <div className="shrink-0 px-4 sm:px-6 py-2.5 border-b border-[#1E232D] bg-[#11141A] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-[#EEF1F6]">
            Mixer de Canais e Instrumentos
          </h2>
          <span className="text-xs text-[#8E98AB] font-mono tabular-nums">
            {song.tracks.length} {song.tracks.length === 1 ? 'faixa' : 'faixas'} · {visibleCount} no piano
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            onClick={() => onSetAllPianoVisible(true)}
            className="text-[#9AA4B8] hover:text-amber-400 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded px-1 py-0.5"
          >
            Mostrar todos no piano
          </button>
          <span className="text-[#2E3545]" aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onSetAllPianoVisible(false)}
            className="text-[#9AA4B8] hover:text-[#F3F5F8] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded px-1 py-0.5"
          >
            Ocultar todos
          </button>
        </div>
      </div>

      {/* Scrollable Track Rows */}
      <div
        data-testid="mixer-track-list"
        className="flex-1 min-h-0 overflow-y-auto studio-scroll divide-y divide-[#1C2029]"
      >
        {song.tracks.map((track) => (
          <TrackRow
            key={track.id}
            track={track}
            state={
              mixerMap[track.id] ?? {
                muted: false,
                solo: false,
                visibleOnPiano: false,
                volume: 0.82,
              }
            }
            audible={isTrackAudible(track.id, mixerMap)}
            isSounding={activeTrackIds.has(track.id)}
            onToggleMute={() => onToggleMute(track.id)}
            onToggleSolo={() => onToggleSolo(track.id)}
            onTogglePianoVisible={() => onTogglePianoVisible(track.id)}
            onVolumeChange={(v) => onVolumeChange(track.id, v)}
            onInstrumentChange={(program, isPercussion) =>
              onInstrumentChange(track.id, program, isPercussion)
            }
          />
        ))}
      </div>
    </div>
  );
}

interface TrackRowProps {
  track: MidiTrackData;
  state: TrackMixerState;
  audible: boolean;
  isSounding: boolean;
  onToggleMute: () => void;
  onToggleSolo: () => void;
  onTogglePianoVisible: () => void;
  onVolumeChange: (volume: number) => void;
  onInstrumentChange: (programNumber: number, isPercussion: boolean) => void;
}

function TrackRow({
  track,
  state,
  audible,
  isSounding,
  onToggleMute,
  onToggleSolo,
  onTogglePianoVisible,
  onVolumeChange,
  onInstrumentChange,
}: TrackRowProps) {
  const volumePercent = Math.round(state.volume * 100);
  const trackDisplayLabel = track.customName
    ? `${track.instrumentName} (${track.customName})`
    : track.instrumentName;
  const selectValue = track.isPercussion ? 'percussion' : `gm:${track.programNumber}`;
  const isInstrumentModified =
    track.programNumber !== track.originalProgramNumber ||
    track.isPercussion !== track.originalIsPercussion;

  const handleSelectChange = (value: string) => {
    if (value === 'percussion') {
      onInstrumentChange(0, true);
      return;
    }
    const parsed = Number(value.replace('gm:', ''));
    if (Number.isFinite(parsed)) {
      onInstrumentChange(parsed, false);
    }
  };

  return (
    <div
      data-testid={`track-row-${track.id}`}
      className={`px-4 sm:px-6 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2.5 md:gap-4 transition-colors ${
        audible ? 'bg-[#11141A]/60 hover:bg-[#171B24]' : 'bg-[#0E1015] opacity-60 hover:opacity-80'
      }`}
    >
      {/* Instrument identity + clean metadata */}
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {/* Channel index & subtle level bar */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-xs tabular-nums text-[#7C869B] w-7">
            CH{String(track.channel + 1).padStart(2, '0')}
          </span>
          <div
            className="w-1.5 h-7 rounded-sm bg-[#1F2430] overflow-hidden flex flex-col justify-end"
            aria-hidden="true"
          >
            <div
              className="w-full transition-all duration-100 rounded-sm"
              style={{
                height: isSounding && audible ? '100%' : '14%',
                backgroundColor: isSounding && audible ? track.color : '#2D3444',
              }}
            />
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0 flex-wrap sm:flex-nowrap">
            <select
              aria-label={`Instrumento do Canal ${track.channel + 1}${track.customName ? ` (${track.customName})` : ''}`}
              value={selectValue}
              onChange={(e) => handleSelectChange(e.target.value)}
              className="max-w-[260px] w-full sm:w-auto px-2 py-1 text-sm font-semibold text-[#F3F5F8] bg-[#161B24] hover:bg-[#1C222E] border border-[#283040] hover:border-[#39445A] rounded-md transition-colors cursor-pointer truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              {GM_INSTRUMENT_GROUPS.map((group) => (
                <optgroup key={group.label} label={group.label} className="bg-[#11141A] text-[#9AA4B8]">
                  {group.items.map((item) => (
                    <option
                      key={item.program}
                      value={`gm:${item.program}`}
                      className="bg-[#11141A] text-[#F3F5F8]"
                    >
                      {String(item.program + 1).padStart(3, '0')} · {item.name}
                    </option>
                  ))}
                </optgroup>
              ))}
              <optgroup label="Bateria / Percussão" className="bg-[#11141A] text-[#9AA4B8]">
                <option value="percussion" className="bg-[#11141A] text-[#F3F5F8]">
                  Standard Drum Kit (Percussão)
                </option>
              </optgroup>
            </select>

            {isInstrumentModified && (
              <button
                type="button"
                onClick={() =>
                  onInstrumentChange(track.originalProgramNumber, track.originalIsPercussion)
                }
                aria-label={`Restaurar instrumento original do Canal ${track.channel + 1}`}
                title="Voltar ao instrumento original do arquivo MIDI"
                className="w-6 h-6 inline-flex items-center justify-center rounded text-amber-400 hover:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
              </button>
            )}

            {track.customName && (
              <span className="text-xs text-[#8E98AB] truncate hidden lg:inline">
                {track.customName}
              </span>
            )}
          </div>
          <p className="text-xs text-[#8E98AB] font-mono tabular-nums mt-0.5">
            Canal {track.channel + 1} · {track.noteCount}{' '}
            {track.noteCount === 1 ? 'nota' : 'notas'}
            {!track.isPercussion && ` · GM #${track.programNumber + 1}`}
            {isInstrumentModified && ' · Modificado'}
          </p>
        </div>
      </div>

      {/* Interactive Controls: Visualizar no Piano, Mute, Solo, Volume */}
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3 shrink-0">
        {/* Visualizar no Piano toggle */}
        <button
          type="button"
          aria-pressed={state.visibleOnPiano}
          aria-label={`Visualizar no Piano: ${trackDisplayLabel}`}
          onClick={onTogglePianoVisible}
          className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
            state.visibleOnPiano
              ? 'bg-[#1D222E] text-[#F3F5F8] border-[#384154]'
              : 'bg-[#141820] text-[#8E98AB] border-[#242934] hover:text-[#D5DBE6] hover:border-[#323A4A]'
          }`}
        >
          <span
            className="w-2.5 h-2.5 rounded-sm shrink-0 transition-opacity"
            style={{
              backgroundColor: state.visibleOnPiano ? track.color : '#384154',
              opacity: state.visibleOnPiano ? 1 : 0.55,
            }}
            aria-hidden="true"
          />
          {state.visibleOnPiano ? (
            <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>Visualizar no Piano</span>
        </button>

        {/* Mute (M) & Solo (S) */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-pressed={state.muted}
            aria-label={`Mutar faixa ${trackDisplayLabel}`}
            title="Mute (M)"
            onClick={onToggleMute}
            className={`w-8 h-8 inline-flex items-center justify-center rounded-md text-xs font-mono font-semibold border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              state.muted
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/60'
                : 'bg-[#171B24] text-[#9AA4B8] border-[#262C38] hover:text-[#F3F5F8] hover:border-[#3A4356]'
            }`}
          >
            M
          </button>

          <button
            type="button"
            aria-pressed={state.solo}
            aria-label={`Solar faixa ${trackDisplayLabel}`}
            title="Solo (S)"
            onClick={onToggleSolo}
            className={`w-8 h-8 inline-flex items-center justify-center rounded-md text-xs font-mono font-semibold border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              state.solo
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/60'
                : 'bg-[#171B24] text-[#9AA4B8] border-[#262C38] hover:text-[#F3F5F8] hover:border-[#3A4356]'
            }`}
          >
            S
          </button>
        </div>

        {/* Individual Volume Slider */}
        <div className="flex items-center gap-2 shrink-0">
          {state.muted || volumePercent === 0 ? (
            <VolumeX className="w-3.5 h-3.5 text-[#6E788C] shrink-0" aria-hidden="true" />
          ) : (
            <Volume2 className="w-3.5 h-3.5 text-[#8E98AB] shrink-0" aria-hidden="true" />
          )}
          <input
            type="range"
            aria-label={`Volume da faixa ${trackDisplayLabel}`}
            min={0}
            max={1}
            step={0.01}
            value={state.volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            className="studio-slider min-w-0 w-24 sm:w-28"
          />
          <span className="font-mono text-[11px] tabular-nums text-[#9AA4B8] w-9 text-right shrink-0">
            {volumePercent}%
          </span>
        </div>
      </div>
    </div>
  );
}
