import type { PoseConfig } from './config.js';
import { readPose, type SavedPose } from './pose.js';
import { isRecord } from './values.js';

const PREFIX = 'mcp-pose-draft:';
const INDEX = 'mcp-pose-drafts';
/** How many poses are kept unsaved. The oldest goes first. */
const KEPT = 20;

/** What `Drafts` needs of `localStorage`, so a test can hand it another. */
export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * The name a pose is kept under: what the server gave to tell this pose from another, which is the
 * arguments of its save tool. A config with none has no name, and its pose is not kept: it could
 * come back in the place of a different one.
 */
export function draftKey({ saveTool, sizes }: PoseConfig): string | undefined {
  return Object.keys(saveTool.arguments).length ? inOrder([saveTool, sizes]) : undefined;
}

/** The same text for the same value, whatever the order its keys came in. */
function inOrder(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) =>
    isRecord(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );
}

/**
 * The pose being made, kept in the browser until it is saved: a chat program starts the page anew
 * whenever the user comes back to the conversation. It is kept with what the server had given
 * when it was made, and is dropped once the server gives something else, saved from elsewhere.
 * A chat program may deny a page its storage; then nothing is kept, and nothing fails.
 */
export class Draft {
  private readonly store: Store | undefined;
  private readonly from: string[];

  /** `given` is what the server opens the page with: a pose, the points of a picture or nothing. */
  constructor(
    private readonly key: string | undefined,
    given: unknown,
    store?: Store,
  ) {
    this.store = key === undefined ? undefined : (store ?? own());
    this.from = [inOrder(given ?? null)];
  }

  read(): SavedPose | undefined {
    try {
      const kept: unknown = JSON.parse(this.store?.getItem(PREFIX + this.key) ?? 'null');
      if (!isRecord(kept) || !Array.isArray(kept['from'])) return undefined;
      return kept['from'].includes(this.from[0]) ? readPose(kept['pose']) : undefined;
    } catch {
      return undefined;
    }
  }

  write(pose: SavedPose): void {
    this.keep(JSON.stringify({ from: this.from, pose }));
  }

  /** `pose` is on the server now, which may give it from here on. */
  saved(pose: SavedPose): void {
    this.from[1] = inOrder(pose);
    this.keep(undefined);
  }

  private keep(text: string | undefined): void {
    const { store, key } = this;
    if (!store || key === undefined) return;
    try {
      const known = this.known().filter(other => other !== key);
      if (text) {
        store.setItem(PREFIX + key, text);
        known.push(key);
      } else {
        store.removeItem(PREFIX + key);
      }
      for (const old of known.splice(0, Math.max(0, known.length - KEPT))) store.removeItem(PREFIX + old);
      store.setItem(INDEX, JSON.stringify(known));
    } catch {
      // Full, or taken away since the page opened: the pose is only on screen.
    }
  }

  private known(): string[] {
    try {
      const list: unknown = JSON.parse(this.store?.getItem(INDEX) ?? '[]');
      return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
    } catch {
      return [];
    }
  }
}

function own(): Store | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined; // a sandboxed frame without storage throws on the very access
  }
}
