import en from '../locales/en.json';
import ptBR from '../locales/pt-BR.json';

type Key = keyof typeof en;
type Table = Readonly<Record<string, string | readonly string[]>>;

/** The languages of the page. The first is for everyone who has none of the others. */
export const TABLES: Readonly<Record<string, Table>> = { en, 'pt-BR': ptBR };

let language = 'en';

/** The language of the page nearest to the ones asked for, in their order. */
export function pickLanguage(...wanted: readonly (string | undefined)[]): string {
  const names = Object.keys(TABLES);
  const base = (tag: string) => tag.toLowerCase().split(/[-_]/)[0];
  for (const tag of wanted) {
    if (!tag) continue;
    const exact = names.find(name => name.toLowerCase() === tag.replace('_', '-').toLowerCase());
    const found = exact ?? names.find(name => base(name) === base(tag));
    if (found) return found;
  }
  return names[0]!;
}

export function setLanguage(name: string): void {
  language = name in TABLES ? name : 'en';
}
export const currentLanguage = (): string => language;

const entry = (key: string) => TABLES[language]?.[key] ?? (en as Table)[key];

/** The text of `key`, with what is between braces filled in. */
export function t(key: Key | (string & {}), fill: Readonly<Record<string, string | number>> = {}): string {
  const text = entry(key);
  if (typeof text !== 'string') return key;
  return text.replace(/\{(\w+)\}/g, (all, name: string) => (name in fill ? String(fill[name]) : all));
}

/** A text of a scale, one of a list. */
export function step(key: string, index: number): string {
  const list = entry(key);
  return Array.isArray(list) ? (list[index] ?? '') : '';
}

/** Fills in the texts of the page's own HTML: `data-t` for the text, `data-t-label` and `data-t-title` for the attributes. */
export function translate(root: Document): void {
  root.documentElement.lang = language;
  for (const el of root.querySelectorAll<HTMLElement>('[data-t]')) el.textContent = t(el.dataset['t']!);
  for (const el of root.querySelectorAll<HTMLElement>('[data-t-label]'))
    el.setAttribute('aria-label', t(el.dataset['tLabel']!));
  for (const el of root.querySelectorAll<HTMLElement>('[data-t-title]')) el.title = t(el.dataset['tTitle']!);
}
