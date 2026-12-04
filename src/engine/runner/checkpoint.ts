import type { IKeyValueStore, ISiteCoverage } from '../../contracts';
import type { IRunFindings } from './types';

/** Storage key prefix for checkpoints. */
export const CHECKPOINT_PREFIX = 'classic-to-html-pages:checkpoint:';
/** Remembers the settings key of the most recent checkpoint. */
export const LAST_CHECKPOINT_KEY = CHECKPOINT_PREFIX + 'last';

/** Saved progress of a run: completed sites with their coverage and findings. */
export interface ICheckpoint {
  version: 1;
  settingsKey: string;
  runId: string;
  startedAt: string;
  resumeCount: number;
  engineVersion: string;
  runAs?: { displayName?: string; login?: string };
  /** Coverage of completed sites (never 'cancelled'). */
  sites: ISiteCoverage[];
  findings: IRunFindings;
}

/**
 * Checkpoint persistence over IKeyValueStore. Storage failures (quota, private mode) never
 * fail a run: the first failure is reported through onWarning and checkpointing stops.
 */
export class CheckpointStore {
  private readonly _store?: IKeyValueStore;
  private readonly _onWarning: (text: string) => void;
  private _disabled: boolean = false;

  public constructor(store: IKeyValueStore | undefined, onWarning: (text: string) => void) {
    this._store = store;
    this._onWarning = onWarning;
  }

  /** False when there is no store or saving has failed during this run. */
  public get enabled(): boolean {
    return !!this._store && !this._disabled;
  }

  public load(settingsKey: string): ICheckpoint | undefined {
    const raw = this._read(CHECKPOINT_PREFIX + settingsKey);
    if (!raw) return undefined;
    try {
      const cp = JSON.parse(raw) as ICheckpoint;
      if (cp && cp.version === 1 && cp.settingsKey === settingsKey && Array.isArray(cp.sites) && cp.findings)
        return cp;
    } catch {
      // unreadable checkpoint: start afresh
    }
    return undefined;
  }

  /** Save; returns false (after one warning) when storage refuses. */
  public save(cp: ICheckpoint): boolean {
    if (!this._store || this._disabled) return false;
    try {
      this._store.setItem(CHECKPOINT_PREFIX + cp.settingsKey, JSON.stringify(cp));
      this._store.setItem(LAST_CHECKPOINT_KEY, cp.settingsKey);
      return true;
    } catch {
      this._disabled = true;
      this._onWarning(
        'Progress could not be saved because browser storage is full or unavailable. The scan continues, but it cannot be resumed if it is interrupted.'
      );
      return false;
    }
  }

  public has(settingsKey?: string): boolean {
    const key = settingsKey || this._read(LAST_CHECKPOINT_KEY);
    return !!key && this.load(key) !== undefined;
  }

  public clear(settingsKey: string): void {
    if (!this._store) return;
    try {
      this._store.removeItem(CHECKPOINT_PREFIX + settingsKey);
      if (this._read(LAST_CHECKPOINT_KEY) === settingsKey) this._store.removeItem(LAST_CHECKPOINT_KEY);
    } catch {
      // clearing is best effort
    }
  }

  private _read(key: string): string | undefined {
    if (!this._store) return undefined;
    try {
      const v = this._store.getItem(key);
      return typeof v === 'string' ? v : undefined;
    } catch {
      return undefined;
    }
  }
}
