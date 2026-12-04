import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { MidiTrackData } from '../types/midi';
import {
  formatSelectedTracksSummary,
  resolveSelectedTracks,
} from '../utils/channelSelectionLogic';

interface MultiChannelSelectorProps {
  id: string;
  label?: string;
  ariaLabel: string;
  tracks: readonly MidiTrackData[];
  selectedTrackIds: readonly string[];
  onToggleTrack: (trackId: string) => void;
  onSetAllTracks: (selectAll: boolean) => void;
  compact?: boolean;
  align?: 'left' | 'right';
  placement?: 'bottom' | 'top';
}

export function MultiChannelSelector({
  id,
  label,
  ariaLabel,
  tracks,
  selectedTrackIds,
  onToggleTrack,
  onSetAllTracks,
  compact = false,
  align = 'right',
  placement = 'bottom',
}: MultiChannelSelectorProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (tracks.length === 0) return null;

  const selectedSet = new Set(selectedTrackIds);
  const selectedTracks = resolveSelectedTracks(tracks, selectedTrackIds);
  const summary = formatSelectedTracksSummary(tracks, selectedTrackIds, compact);
  const allSelected = selectedTracks.length === tracks.length;

  return (
    <div
      ref={rootRef}
      data-channel-selector="true"
      onMouseDown={(e) => {
        if (compact) e.stopPropagation();
      }}
      className="relative flex items-center gap-2 min-w-0"
    >
      {label && !compact && (
        <label
          htmlFor={id}
          className="text-xs text-[#8E98AB] whitespace-nowrap shrink-0"
        >
          {label}
        </label>
      )}

      <button
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        className={
          compact
            ? 'inline-flex items-center gap-1.5 max-w-[146px] h-5 px-1.5 text-[10px] font-medium text-[#D8DFEC] bg-[#151A25] hover:bg-[#1C2332] border border-[#262F42] rounded cursor-pointer transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-500'
            : 'inline-flex items-center gap-2 max-w-[300px] px-2.5 py-1 text-xs font-semibold text-[#F3F5F8] bg-[#161B24] hover:bg-[#1C222E] border border-[#283040] hover:border-[#39445A] rounded-md cursor-pointer transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500'
        }
      >
        {selectedTracks.length > 0 && (
          <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
            {selectedTracks.slice(0, compact ? 2 : 3).map((t) => (
              <span
                key={t.id}
                className={compact ? 'w-1.5 h-1.5 rounded-xs' : 'w-2 h-2 rounded-xs'}
                style={{ backgroundColor: t.color }}
              />
            ))}
          </span>
        )}
        <span className="truncate">{summary}</span>
        <ChevronDown
          className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} text-[#8E98AB] shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={ariaLabel}
          data-testid={`${id}-menu`}
          className={`absolute ${
            placement === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          } z-50 w-[290px] max-w-[85vw] rounded-lg border border-[#2C3548] bg-[#121620] shadow-xl overflow-hidden ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          {/* Quick Select All / Clear Header */}
          <div className="px-3 py-2 border-b border-[#1E2534] bg-[#0E121B] flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono tabular-nums text-[#8E98AB]">
              {selectedTracks.length}/{tracks.length}{' '}
              {selectedTracks.length === 1 ? 'canal' : 'canais'}
            </span>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => onSetAllTracks(true)}
                disabled={allSelected}
                className="text-[#CBD3E1] hover:text-amber-400 disabled:opacity-40 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-500 rounded px-1"
              >
                Todos
              </button>
              <span className="text-[#2E3545]" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onSetAllTracks(false)}
                disabled={selectedTracks.length === 0}
                className="text-[#9AA4B8] hover:text-[#F3F5F8] disabled:opacity-40 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-500 rounded px-1"
              >
                Limpar
              </button>
            </div>
          </div>

          {/* Multi-Channel Checkbox List */}
          <div className="max-h-60 overflow-y-auto studio-scroll py-1">
            {tracks.map((track) => {
              const checked = selectedSet.has(track.id);
              const chLabel = `CH${String(track.channel + 1).padStart(2, '0')}`;
              return (
                <label
                  key={track.id}
                  className={`flex items-center gap-2.5 px-3 py-1.5 cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[#1A2130] text-[#F3F5F8]'
                      : 'text-[#B8C2D4] hover:bg-[#171C28] hover:text-[#EEF1F6]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleTrack(track.id)}
                    aria-label={`${chLabel} ${track.instrumentName}${track.customName ? ` (${track.customName})` : ''}`}
                    className="sr-only"
                  />
                  <span
                    className={`w-4 h-4 rounded-xs border flex items-center justify-center shrink-0 transition-colors ${
                      checked
                        ? 'bg-amber-500 border-amber-400 text-[#0D0F13]'
                        : 'bg-[#10141D] border-[#323C52]'
                    }`}
                    aria-hidden="true"
                  >
                    {checked && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{ backgroundColor: track.color }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium">
                    <span className="font-mono text-[11px] text-[#8E98AB] mr-1.5">
                      {chLabel}
                    </span>
                    {track.instrumentName}
                    {track.customName ? ` (${track.customName})` : ''}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[#7C869B] shrink-0">
                    {track.noteCount}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
