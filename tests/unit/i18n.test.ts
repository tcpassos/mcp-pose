import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { pickLanguage, setLanguage, step, t, TABLES } from '../../src/core/i18n.js';
import presets from '../../src/data/poses.json';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const holes = (text: string | readonly string[]) => [...String(text).matchAll(/\{\w+\}/g)].map(m => m[0]).sort();
const en = TABLES['en']!;
afterEach(() => setLanguage('en'));

describe.each(Object.keys(TABLES))('the texts in %s', name => {
  const table = TABLES[name]!;
  it('are all there, with the same words to fill in', () => {
    expect(Object.keys(table).sort()).toEqual(Object.keys(en).sort());
    for (const key in en) {
      expect(holes(table[key]!), key).toEqual(holes(en[key]!));
      expect(Array.isArray(table[key]) ? table[key].length : 1, key).toBe(Array.isArray(en[key]) ? en[key].length : 1);
    }
  });
});

it('has every text the page names', () => {
  const html = [...source('index.html').matchAll(/data-t(?:-label|-title)?="([^"]+)"/g)].map(m => m[1]!);
  const code = ['src/main.js', 'src/editor/editor.js'].flatMap(path =>
    [
      ...source(path).matchAll(
        /'((?:bar|body|camera|card|finger|guide|handle|list|page|part|poses|said|save|stage)\.\w+)'/g,
      ),
    ].map(m => m[1]!),
  );
  expect(html.length).toBeGreaterThan(40);
  expect(code.length).toBeGreaterThan(40);
  for (const key of [...html, ...code]) expect(key in en || `${key}.man` in en, key).toBe(true);
  for (const [id, pose] of Object.entries(presets)) {
    expect(en).toHaveProperty([`pose.${id}`]);
    expect(en).toHaveProperty([`group.${pose.in}`]);
  }
});

it('picks the nearest language', () => {
  expect(pickLanguage('pt-BR')).toBe('pt-BR');
  expect(pickLanguage('pt-PT')).toBe('pt-BR');
  expect(pickLanguage(undefined, 'pt_br')).toBe('pt-BR');
  expect(pickLanguage('ja', 'pt')).toBe('pt-BR');
  expect(pickLanguage('en-GB', 'pt')).toBe('en');
  expect(pickLanguage('ja')).toBe('en');
});

it('fills in and falls back', () => {
  setLanguage('pt-BR');
  expect(t('bar.person', { n: 2 })).toBe('Pessoa 2');
  expect(step('body.weights.man', 0)).toBe('Muito magro');
  expect(t('no.such_text')).toBe('no.such_text');
});
