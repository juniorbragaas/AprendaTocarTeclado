import type { MidiTrackData } from '../types/midi';

/**
 * Supports single track ID (legacy / unit tests), multiple selected track IDs, or null.
 */
export type TrackSelection = string | readonly string[] | null;

/**
 * Normalizes any TrackSelection into a deduplicated array of non-empty track IDs.
 */
export function normalizeTrackSelection(selection: TrackSelection): string[] {
  if (!selection) return [];
  if (typeof selection === 'string') {
    return selection.length > 0 ? [selection] : [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of selection) {
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/**
 * Resolves the subset of tracks matching a TrackSelection (preserving song track order).
 */
export function resolveSelectedTracks(
  tracks: readonly MidiTrackData[],
  selection: TrackSelection
): MidiTrackData[] {
  const ids = normalizeTrackSelection(selection);
  if (ids.length === 0) return [];
  const idSet = new Set(ids);
  return tracks.filter((t) => idSet.has(t.id));
}

/**
 * Toggles a track ID in or out of a multi-channel selection array.
 */
export function toggleTrackInSelection(
  currentIds: readonly string[],
  trackId: string
): string[] {
  if (!trackId) return [...currentIds];
  if (currentIds.includes(trackId)) {
    return currentIds.filter((id) => id !== trackId);
  }
  return [...currentIds, trackId];
}

/**
 * Formats a concise single-line summary for multi-channel selector buttons.
 */
export function formatSelectedTracksSummary(
  tracks: readonly MidiTrackData[],
  selectedIds: readonly string[],
  compact = false
): string {
  const selectedTracks = resolveSelectedTracks(tracks, selectedIds);
  if (selectedTracks.length === 0) {
    return compact ? 'Nenhum canal' : 'Nenhum canal selecionado';
  }
  if (selectedTracks.length === 1) {
    const t = selectedTracks[0];
    const ch = `CH${String(t.channel + 1).padStart(2, '0')}`;
    return compact
      ? `${ch} · ${t.instrumentName}`
      : `${ch} · ${t.instrumentName}${t.customName ? ` (${t.customName})` : ''}`;
  }
  if (tracks.length > 1 && selectedTracks.length === tracks.length) {
    return compact
      ? `Todos (${selectedTracks.length})`
      : `Todos os canais (${selectedTracks.length})`;
  }
  const channelCodes = selectedTracks
    .slice(0, compact ? 2 : 3)
    .map((t) => `CH${String(t.channel + 1).padStart(2, '0')}`)
    .join(', ');
  if (selectedTracks.length <= (compact ? 2 : 3)) {
    return `${selectedTracks.length} canais · ${channelCodes}`;
  }
  return compact
    ? `${selectedTracks.length} canais`
    : `${selectedTracks.length} canais · ${channelCodes} +${selectedTracks.length - 3}`;
}
