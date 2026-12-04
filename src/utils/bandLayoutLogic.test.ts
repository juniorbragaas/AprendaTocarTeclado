import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BAND_GRID_SIZE,
  BAND_INSTRUMENTS,
  DEFAULT_BAND_GRID,
  createDefaultBandGrid,
  getRowColFromSlotIndex,
  getSlotIndexFromRowCol,
  isDefaultBandGrid,
  moveBandSlot,
  sanitizeBandGrid,
} from './bandLayoutLogic';

test('DEFAULT_BAND_GRID matches exact requested 3x3 initial coordinates', () => {
  assert.equal(DEFAULT_BAND_GRID.length, 9);

  // Piano: 1 linha, 1 coluna -> index 0
  assert.equal(DEFAULT_BAND_GRID[getSlotIndexFromRowCol(1, 1)], 'piano');
  // Guitarra: 1 linha, 3 coluna -> index 2
  assert.equal(DEFAULT_BAND_GRID[getSlotIndexFromRowCol(1, 3)], 'guitar');
  // Voz: 2 linha, 2 coluna -> index 4
  assert.equal(DEFAULT_BAND_GRID[getSlotIndexFromRowCol(2, 2)], 'voice');
  // Bateria: 3 linha, 1 coluna -> index 6
  assert.equal(DEFAULT_BAND_GRID[getSlotIndexFromRowCol(3, 1)], 'drums');
  // Baixo: 3 linha, 3 coluna -> index 8
  assert.equal(DEFAULT_BAND_GRID[getSlotIndexFromRowCol(3, 3)], 'bass');

  // Empty positions: (1,2), (2,1), (2,3), (3,2)
  assert.equal(DEFAULT_BAND_GRID[getSlotIndexFromRowCol(1, 2)], null);
  assert.equal(DEFAULT_BAND_GRID[getSlotIndexFromRowCol(2, 1)], null);
  assert.equal(DEFAULT_BAND_GRID[getSlotIndexFromRowCol(2, 3)], null);
  assert.equal(DEFAULT_BAND_GRID[getSlotIndexFromRowCol(3, 2)], null);

  assert.deepEqual(getRowColFromSlotIndex(0), { row: 1, col: 1 });
  assert.deepEqual(getRowColFromSlotIndex(4), { row: 2, col: 2 });
  assert.deepEqual(getRowColFromSlotIndex(6), { row: 3, col: 1 });
  assert.deepEqual(getRowColFromSlotIndex(8), { row: 3, col: 3 });
  assert.equal(isDefaultBandGrid(createDefaultBandGrid()), true);
});

test('moveBandSlot moves an instrument into an empty slot immutably', () => {
  const initial = createDefaultBandGrid();
  // Move Voz (index 4, L2C2) -> L1C2 (index 1)
  const moved = moveBandSlot(initial, 4, 1);

  assert.equal(initial[4], 'voice', 'original grid must remain immutable');
  assert.equal(moved[1], 'voice');
  assert.equal(moved[4], null);
  assert.equal(isDefaultBandGrid(moved), false);

  // All 5 unique instruments remain present
  const present = moved.filter(Boolean).sort();
  assert.deepEqual(present, [...BAND_INSTRUMENTS].sort());
});

test('moveBandSlot swaps two occupied instruments cleanly', () => {
  const initial = createDefaultBandGrid();
  // Swap Guitarra (index 2, L1C3) with Baixo (index 8, L3C3)
  const swapped = moveBandSlot(initial, 2, 8);

  assert.equal(swapped[2], 'bass');
  assert.equal(swapped[8], 'guitar');
  assert.equal(swapped[0], 'piano');
  assert.equal(swapped[4], 'voice');
  assert.equal(swapped[6], 'drums');
});

test('moveBandSlot ignores empty source or out-of-bounds indices safely', () => {
  const initial = createDefaultBandGrid();
  assert.deepEqual(moveBandSlot(initial, 1, 0), initial); // empty source
  assert.deepEqual(moveBandSlot(initial, -1, 0), initial);
  assert.deepEqual(moveBandSlot(initial, 0, BAND_GRID_SIZE), initial);
  assert.deepEqual(moveBandSlot(initial, 0, 0), initial);
});

test('sanitizeBandGrid restores valid custom layouts and falls back safely on corrupted input', () => {
  const custom = ['drums', 'piano', null, 'voice', null, 'guitar', null, 'bass', null];
  assert.deepEqual(sanitizeBandGrid(custom), custom);

  // Corrupted: duplicate instrument
  assert.deepEqual(
    sanitizeBandGrid(['piano', 'piano', 'guitar', null, 'voice', null, 'drums', null, 'bass']),
    createDefaultBandGrid()
  );
  // Corrupted: missing bass
  assert.deepEqual(
    sanitizeBandGrid(['piano', null, 'guitar', null, 'voice', null, 'drums', null, null]),
    createDefaultBandGrid()
  );
  // Corrupted: wrong type/length
  assert.deepEqual(sanitizeBandGrid(null), createDefaultBandGrid());
  assert.deepEqual(sanitizeBandGrid(['piano']), createDefaultBandGrid());
});
