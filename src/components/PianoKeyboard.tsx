import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, Keyboard } from 'lucide-react';
import type { ActiveNoteSignal, ClassifiedPianoActivity, PianoKeyDescriptor } from '../types/midi';
import { FIVE_OCTAVE_KEYS } from '../utils/midiLogic';

interface PianoKeyboardProps {
  activity: ClassifiedPianoActivity;
  pcKeyboardEnabled: boolean;
  onTogglePcKeyboard: () => void;
  onKeyDown: (midi: number) => void;
  onKeyUp: (midi: number) => void;
  embedded?: boolean;
}

const WHITE_KEYS = FIVE_OCTAVE_KEYS.filter((k) => !k.isBlack);
const BLACK_KEYS = FIVE_OCTAVE_KEYS.filter((k) => k.isBlack);

function buildKeyBackground(signals: ActiveNoteSignal[] | undefined): string | undefined {
  if (!signals || signals.length === 0) return undefined;
  const uniqueColors = Array.from(new Set(signals.map((s) => s.color)));
  if (uniqueColors.length === 1) {
    return uniqueColors[0];
  }
  const stops = uniqueColors.map((color, idx) => {
    const start = Math.round((idx / uniqueColors.length) * 100);
    const end = Math.round(((idx + 1) / uniqueColors.length) * 100);
    return `${color} ${start}%, ${color} ${end}%`;
  });
  return `linear-gradient(180deg, ${stops.join(', ')})`;
}

export function PianoKeyboard({
  activity,
  pcKeyboardEnabled,
  onTogglePcKeyboard,
  onKeyDown,
  onKeyUp,
  embedded = false,
}: PianoKeyboardProps) {
  const isPointerDownRef = useRef(false);
  const currentPointerMidiRef = useRef<number | null>(null);

  useEffect(() => {
    const handleGlobalPointerUp = () => {
      if (currentPointerMidiRef.current !== null) {
        onKeyUp(currentPointerMidiRef.current);
        currentPointerMidiRef.current = null;
      }
      isPointerDownRef.current = false;
    };

    window.addEventListener('pointerup', handleGlobalPointerUp);
    window.addEventListener('pointercancel', handleGlobalPointerUp);
    return () => {
      window.removeEventListener('pointerup', handleGlobalPointerUp);
      window.removeEventListener('pointercancel', handleGlobalPointerUp);
    };
  }, [onKeyUp]);

  const handleKeyPointerDown = (midi: number) => {
    isPointerDownRef.current = true;
    if (currentPointerMidiRef.current !== null && currentPointerMidiRef.current !== midi) {
      onKeyUp(currentPointerMidiRef.current);
    }
    currentPointerMidiRef.current = midi;
    onKeyDown(midi);
  };

  const handleKeyPointerEnter = (midi: number) => {
    if (!isPointerDownRef.current) return;
    if (currentPointerMidiRef.current !== null && currentPointerMidiRef.current !== midi) {
      onKeyUp(currentPointerMidiRef.current);
    }
    currentPointerMidiRef.current = midi;
    onKeyDown(midi);
  };

  const handleKeyPointerLeave = (midi: number) => {
    if (!isPointerDownRef.current) return;
    if (currentPointerMidiRef.current === midi) {
      onKeyUp(midi);
      currentPointerMidiRef.current = null;
    }
  };

  const activeNoteNames = Array.from(activity.inRange.keys())
    .sort((a, b) => a - b)
    .map((midi) => activity.inRange.get(midi)?.[0]?.noteName)
    .filter((name): name is string => Boolean(name));

  const belowLabels = Array.from(new Set(activity.belowRange.map((n) => n.noteName))).slice(0, 4);
  const aboveLabels = Array.from(new Set(activity.aboveRange.map((n) => n.noteName))).slice(0, 4);
  const hasBelow = belowLabels.length > 0;
  const hasAbove = aboveLabels.length > 0;

  if (embedded) {
    return (
      <section
        aria-label="Teclado de piano virtual de 5 oitavas (C2 a C7)"
        data-testid="piano-section"
        className="flex-1 min-h-0 h-full w-full flex flex-col bg-[#080A0F] select-none overflow-hidden"
      >
        {/* Compact live active-notes readout strip */}
        <div className="shrink-0 px-2.5 py-1 bg-[#0C0F16] border-b border-[#1A202D] flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
          <span
            className={
              hasBelow ? 'text-rose-300 font-semibold whitespace-nowrap' : 'text-[#5A657A] whitespace-nowrap'
            }
          >
            {hasBelow ? `<C2 ${belowLabels[0]}` : 'C2'}
          </span>
          <span
            data-testid="active-notes-readout"
            className="text-[#E2E7F0] truncate text-center flex-1"
          >
            {activeNoteNames.length > 0 ? activeNoteNames.slice(0, 7).join(' · ') : '5 Oitavas · C2–C7'}
          </span>
          <span
            className={
              hasAbove ? 'text-sky-300 font-semibold whitespace-nowrap' : 'text-[#5A657A] whitespace-nowrap'
            }
          >
            {hasAbove ? `>C7 ${aboveLabels[0]}` : 'C7'}
          </span>
        </div>

        {/* Full-height proportional 61-key bed (zero horizontal scroll inside tile) */}
        <div className="relative flex-1 min-h-0 w-full px-1.5 pt-1 pb-1.5 bg-[#07090E] flex flex-col">
          {hasBelow && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-1 bottom-1.5 w-1 bg-rose-500 z-30"
            />
          )}
          {hasAbove && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-0 top-1 bottom-1.5 w-1 bg-sky-400 z-30"
            />
          )}
          <div
            data-testid="piano-keys-container"
            className="relative flex-1 min-h-0 w-full rounded-b overflow-hidden shadow-[inset_0_3px_8px_rgba(0,0,0,0.65)]"
          >
            {WHITE_KEYS.map((key) => (
              <PianoKeyButton
                key={key.midi}
                descriptor={key}
                signals={activity.inRange.get(key.midi)}
                compact
                onPointerDown={() => handleKeyPointerDown(key.midi)}
                onPointerEnter={() => handleKeyPointerEnter(key.midi)}
                onPointerLeave={() => handleKeyPointerLeave(key.midi)}
              />
            ))}
            {BLACK_KEYS.map((key) => (
              <PianoKeyButton
                key={key.midi}
                descriptor={key}
                signals={activity.inRange.get(key.midi)}
                compact
                onPointerDown={() => handleKeyPointerDown(key.midi)}
                onPointerEnter={() => handleKeyPointerEnter(key.midi)}
                onPointerLeave={() => handleKeyPointerLeave(key.midi)}
              />
            ))}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Teclado de piano virtual de 5 oitavas (C2 a C7)"
      data-testid="piano-section"
      className="shrink-0 border-t border-[#262C38] bg-[#0B0D11] select-none"
    >
      {/* Piano Bezel Header: Out-of-Range Indicators + Live Active Notes + PC Keyboard Toggle */}
      <div className="px-3 sm:px-5 py-2 border-b border-[#1B202B] bg-[#11141B] flex items-center justify-between gap-3">
        {/* Left Out-of-Range Indicator (< C2) */}
        <div
          data-testid="out-of-range-left"
          data-active={hasBelow ? 'true' : 'false'}
          className={`flex items-center gap-1.5 text-xs font-mono tabular-nums px-2 py-0.5 rounded border transition-colors whitespace-nowrap shrink-0 ${
            hasBelow
              ? 'bg-rose-500/15 text-rose-300 border-rose-500/50'
              : 'bg-transparent text-[#596275] border-transparent'
          }`}
        >
          <ChevronLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            {hasBelow ? `Abaixo de C2: ${belowLabels.join(', ')}` : 'C2'}
          </span>
        </div>

        {/* Center: Live Note Readout + Computer Keyboard Switch */}
        <div className="flex items-center justify-center gap-4 min-w-0 flex-1">
          <div className="hidden md:flex items-center gap-2 min-w-0 truncate">
            <span className="text-xs text-[#7C869B] whitespace-nowrap">Piano 5 Oitavas (C2–C7)</span>
            <span className="text-[#2E3545]" aria-hidden="true">·</span>
            <span
              data-testid="active-notes-readout"
              className="font-mono text-xs tabular-nums text-[#E2E7F0] truncate"
            >
              {activeNoteNames.length > 0
                ? activeNoteNames.join(' · ')
                : 'Clique nas teclas ou pressione play'}
            </span>
          </div>

          <button
            type="button"
            aria-pressed={pcKeyboardEnabled}
            onClick={onTogglePcKeyboard}
            title="Ativar ou desativar execução pelo teclado do computador (Z–M e Q–P)"
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              pcKeyboardEnabled
                ? 'bg-[#1D222E] text-[#D5DBE6] border-[#31394A]'
                : 'bg-transparent text-[#6E788C] border-[#222733] hover:text-[#9AA4B8]'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            <span>Teclado PC: {pcKeyboardEnabled ? 'Z–M / Q–P' : 'Desativado'}</span>
          </button>
        </div>

        {/* Right Out-of-Range Indicator (> C7) */}
        <div
          data-testid="out-of-range-right"
          data-active={hasAbove ? 'true' : 'false'}
          className={`flex items-center gap-1.5 text-xs font-mono tabular-nums px-2 py-0.5 rounded border transition-colors whitespace-nowrap shrink-0 ${
            hasAbove
              ? 'bg-sky-500/15 text-sky-300 border-sky-500/50'
              : 'bg-transparent text-[#596275] border-transparent'
          }`}
        >
          <span>
            {hasAbove ? `Acima de C7: ${aboveLabels.join(', ')}` : 'C7'}
          </span>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        </div>
      </div>

      {/* 61-Key Proportional Piano Surface */}
      <div className="relative w-full overflow-x-auto studio-scroll px-2 sm:px-3 pt-1.5 pb-2.5 bg-[#090B0E]">
        {/* Edge accent strips when out-of-range notes fire */}
        {hasBelow && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-1.5 bottom-2.5 w-1.5 bg-rose-500 z-30"
          />
        )}
        {hasAbove && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-1.5 bottom-2.5 w-1.5 bg-sky-400 z-30"
          />
        )}

        <div
          data-testid="piano-keys-container"
          className="relative w-full min-w-[780px] lg:min-w-0 h-[142px] sm:h-[164px] rounded-b-md overflow-hidden shadow-[inset_0_4px_10px_rgba(0,0,0,0.65)]"
        >
          {/* White Keys Layer (36 keys) */}
          {WHITE_KEYS.map((key) => (
            <PianoKeyButton
              key={key.midi}
              descriptor={key}
              signals={activity.inRange.get(key.midi)}
              onPointerDown={() => handleKeyPointerDown(key.midi)}
              onPointerEnter={() => handleKeyPointerEnter(key.midi)}
              onPointerLeave={() => handleKeyPointerLeave(key.midi)}
            />
          ))}

          {/* Black Keys Layer (25 keys) */}
          {BLACK_KEYS.map((key) => (
            <PianoKeyButton
              key={key.midi}
              descriptor={key}
              signals={activity.inRange.get(key.midi)}
              onPointerDown={() => handleKeyPointerDown(key.midi)}
              onPointerEnter={() => handleKeyPointerEnter(key.midi)}
              onPointerLeave={() => handleKeyPointerLeave(key.midi)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

interface PianoKeyButtonProps {
  descriptor: PianoKeyDescriptor;
  signals: ActiveNoteSignal[] | undefined;
  compact?: boolean;
  onPointerDown: () => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}

function PianoKeyButton({
  descriptor,
  signals,
  compact = false,
  onPointerDown,
  onPointerEnter,
  onPointerLeave,
}: PianoKeyButtonProps) {
  const isActive = Boolean(signals && signals.length > 0);
  const activeBackground = buildKeyBackground(signals);
  const isOctaveC = descriptor.pitchClass === 'C';

  if (descriptor.isBlack) {
    return (
      <button
        type="button"
        data-midi={descriptor.midi}
        data-active={isActive ? 'true' : 'false'}
        aria-label={`Tecla ${descriptor.noteName}`}
        onPointerDown={(e) => {
          e.preventDefault();
          onPointerDown();
        }}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        style={{
          left: `${descriptor.leftPercent}%`,
          width: `${descriptor.widthPercent}%`,
          background: activeBackground,
        }}
        className={`absolute top-0 z-20 h-[61%] rounded-b-[4px] border-x border-b border-[#060709] flex flex-col items-center justify-end pb-1 transition-transform duration-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
          isActive
            ? 'translate-y-[1px] shadow-[inset_0_-2px_4px_rgba(0,0,0,0.45),0_2px_10px_rgba(0,0,0,0.5)]'
            : 'bg-gradient-to-b from-[#232833] via-[#14171E] to-[#0E1015] hover:from-[#2C3240] shadow-[0_3px_5px_rgba(0,0,0,0.75)]'
        }`}
      >
        {isActive && !compact && (
          <span className="font-mono text-[9px] font-bold leading-none text-[#0A0C10] bg-white/85 px-0.5 py-[1px] rounded-[2px] tracking-tighter">
            {descriptor.noteName}
          </span>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      data-midi={descriptor.midi}
      data-active={isActive ? 'true' : 'false'}
      aria-label={`Tecla ${descriptor.noteName}`}
      onPointerDown={(e) => {
        e.preventDefault();
        onPointerDown();
      }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      style={{
        left: `${descriptor.leftPercent}%`,
        width: `${descriptor.widthPercent}%`,
        background: activeBackground,
      }}
      className={`absolute top-0 bottom-0 z-10 rounded-b-[4px] border-r border-b border-[#1A1E26] flex flex-col items-center justify-end ${
        compact ? 'pb-1' : 'pb-2'
      } transition-transform duration-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-500 ${
        isActive
          ? 'translate-y-[1px] shadow-[inset_0_-4px_8px_rgba(0,0,0,0.28)]'
          : 'bg-gradient-to-b from-[#ECEFF4] via-[#F7F8FA] to-[#E1E5ED] hover:from-[#FFFFFF] hover:to-[#EDF0F6]'
      }`}
    >
      {isActive && !compact ? (
        <span className="font-mono text-[10px] font-bold leading-none text-[#0A0C10] bg-white/80 px-1 py-0.5 rounded-[2px]">
          {descriptor.noteName}
        </span>
      ) : isOctaveC ? (
        <span
          className={`font-mono leading-none ${
            compact ? 'text-[8px] font-semibold text-[#5C677B]' : 'text-[10px] font-medium text-[#647084]'
          }`}
        >
          {descriptor.noteName}
        </span>
      ) : null}
    </button>
  );
}
