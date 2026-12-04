export type BandInstrumentId = 'piano' | 'drums' | 'voice' | 'guitar' | 'bass';

export type BandGridSlots = (BandInstrumentId | null)[];

export interface BandInstrumentMeta {
  id: BandInstrumentId;
  label: string;
  shortLabel: string;
  accentColor: string;
}

export const BAND_GRID_ROWS = 3;
export const BAND_GRID_COLS = 3;
export const BAND_GRID_SIZE = BAND_GRID_ROWS * BAND_GRID_COLS;

export const BAND_INSTRUMENTS: readonly BandInstrumentId[] = [
  'piano',
  'drums',
  'voice',
  'guitar',
  'bass',
];

export const BAND_INSTRUMENT_META: Record<BandInstrumentId, BandInstrumentMeta> = {
  piano: {
    id: 'piano',
    label: 'Piano',
    shortLabel: 'Piano',
    accentColor: '#F59E0B',
  },
  drums: {
    id: 'drums',
    label: 'Bateria',
    shortLabel: 'Bateria',
    accentColor: '#EF4444',
  },
  voice: {
    id: 'voice',
    label: 'Voz',
    shortLabel: 'Voz',
    accentColor: '#EC4899',
  },
  guitar: {
    id: 'guitar',
    label: 'Guitarra',
    shortLabel: 'Guitarra',
    accentColor: '#38BDF8',
  },
  bass: {
    id: 'bass',
    label: 'Baixo',
    shortLabel: 'Baixo',
    accentColor: '#A855F7',
  },
};

/**
 * Default 3x3 Band Stage layout (row-major 0..8):
 * - Row 1, Col 1 (index 0): Piano
 * - Row 1, Col 3 (index 2): Guitarra
 * - Row 2, Col 2 (index 4): Voz
 * - Row 3, Col 1 (index 6): Bateria
 * - Row 3, Col 3 (index 8): Baixo
 * - Empty slots: indices 1, 3, 5, 7
 */
export const DEFAULT_BAND_GRID: readonly (BandInstrumentId | null)[] = [
  'piano',
  null,
  'guitar',
  null,
  'voice',
  null,
  'drums',
  null,
  'bass',
];

export function createDefaultBandGrid(): BandGridSlots {
  return [...DEFAULT_BAND_GRID];
}

export function getRowColFromSlotIndex(index: number): { row: number; col: number } {
  const safe = Math.max(0, Math.min(BAND_GRID_SIZE - 1, Math.floor(index)));
  return {
    row: Math.floor(safe / BAND_GRID_COLS) + 1,
    col: (safe % BAND_GRID_COLS) + 1,
  };
}

export function getSlotIndexFromRowCol(row: number, col: number): number {
  const r = Math.max(1, Math.min(BAND_GRID_ROWS, Math.floor(row)));
  const c = Math.max(1, Math.min(BAND_GRID_COLS, Math.floor(col)));
  return (r - 1) * BAND_GRID_COLS + (c - 1);
}

/**
 * Moves or swaps the instrument at `fromIndex` to `toIndex`.
 * - If `toIndex` is empty, moves the instrument there and clears `fromIndex`.
 * - If `toIndex` has another instrument, swaps their positions cleanly.
 * - Always returns a new immutable array of length 9.
 */
export function moveBandSlot(
  grid: readonly (BandInstrumentId | null)[],
  fromIndex: number,
  toIndex: number
): BandGridSlots {
  if (
    fromIndex === toIndex ||
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    fromIndex >= BAND_GRID_SIZE ||
    toIndex < 0 ||
    toIndex >= BAND_GRID_SIZE
  ) {
    return [...grid];
  }

  const source = grid[fromIndex];
  if (!source) {
    return [...grid];
  }

  const next = [...grid];
  const target = next[toIndex];
  next[toIndex] = source;
  next[fromIndex] = target;
  return next;
}

export function isDefaultBandGrid(grid: readonly (BandInstrumentId | null)[]): boolean {
  if (grid.length !== BAND_GRID_SIZE) return false;
  for (let i = 0; i < BAND_GRID_SIZE; i++) {
    if (grid[i] !== DEFAULT_BAND_GRID[i]) return false;
  }
  return true;
}

/**
 * Validates any persisted layout (e.g. from localStorage) ensuring length 9
 * and each of the 5 band instruments appears strictly once.
 */
export function sanitizeBandGrid(raw: unknown): BandGridSlots {
  if (!Array.isArray(raw) || raw.length !== BAND_GRID_SIZE) {
    return createDefaultBandGrid();
  }

  const seen = new Set<BandInstrumentId>();
  const validSet = new Set<string>(BAND_INSTRUMENTS);
  const result: BandGridSlots = new Array(BAND_GRID_SIZE).fill(null);

  for (let i = 0; i < BAND_GRID_SIZE; i++) {
    const val = raw[i];
    if (val === null) {
      result[i] = null;
    } else if (typeof val === 'string' && validSet.has(val)) {
      const id = val as BandInstrumentId;
      if (seen.has(id)) {
        return createDefaultBandGrid();
      }
      seen.add(id);
      result[i] = id;
    } else {
      return createDefaultBandGrid();
    }
  }

  if (seen.size !== BAND_INSTRUMENTS.length) {
    return createDefaultBandGrid();
  }

  return result;
}
