import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRIMARY_MODEL_ITEMS,
  VISUAL_EFFECT_ITEMS,
  getNavigationBreadcrumb,
  isPrimaryModelMode,
  isVisualEffectMode,
  resolveNavigationTarget,
} from './navigationLogic';

test('PRIMARY_MODEL_ITEMS lists only Piano, Voz, Bateria, Guitarra, Baixo in exact order', () => {
  assert.deepEqual(
    PRIMARY_MODEL_ITEMS.map((item) => item.label),
    ['Piano', 'Voz', 'Bateria', 'Guitarra', 'Baixo']
  );
  assert.equal(isPrimaryModelMode('band'), false);
  assert.equal(isPrimaryModelMode('highway'), false);
  assert.equal(isPrimaryModelMode('path'), false);
});

test('VISUAL_EFFECT_ITEMS contains Pista 3D and Caminho Musical', () => {
  assert.deepEqual(
    VISUAL_EFFECT_ITEMS.map((item) => item.label),
    ['Pista 3D', 'Caminho Musical']
  );
  assert.equal(isVisualEffectMode('highway'), true);
  assert.equal(isVisualEffectMode('path'), true);
  assert.equal(isVisualEffectMode('band'), false);
});

test('resolveNavigationTarget transitions cleanly across Início, Coleção, Modelos, Banda, Efeitos Visuais, and Estúdio', () => {
  const start = { view: 'home' as const, visualizerMode: 'piano' as const };

  const band = resolveNavigationTarget(start, { type: 'model', mode: 'band' });
  assert.deepEqual(band, { view: 'model', visualizerMode: 'band' });

  const effect = resolveNavigationTarget(band, { type: 'model', mode: 'highway' });
  assert.deepEqual(effect, { view: 'model', visualizerMode: 'highway' });

  const studio = resolveNavigationTarget(effect, { type: 'studio' });
  assert.deepEqual(studio, { view: 'studio', visualizerMode: 'piano' });

  const home = resolveNavigationTarget(studio, { type: 'home' });
  assert.deepEqual(home, { view: 'home', visualizerMode: 'piano' });
});

test('getNavigationBreadcrumb formats clear Portuguese labels for Modelos, Banda, and Efeitos Visuais', () => {
  assert.equal(getNavigationBreadcrumb('home', 'piano'), 'Início');
  assert.equal(getNavigationBreadcrumb('collection', 'piano'), 'Minha Coleção');
  assert.equal(getNavigationBreadcrumb('studio', 'piano'), 'Estúdio');
  assert.equal(getNavigationBreadcrumb('model', 'drums'), 'Modelos · Bateria');
  assert.equal(getNavigationBreadcrumb('model', 'band'), 'Banda');
  assert.equal(getNavigationBreadcrumb('model', 'highway'), 'Efeitos Visuais · Pista 3D');
  assert.equal(getNavigationBreadcrumb('model', 'path'), 'Efeitos Visuais · Caminho Musical');
});
