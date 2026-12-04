import type {
  IClassicPageFinding,
  IClock,
  IHtmlPageFinding,
  IHtmlParser,
  IKeyValueStore,
  ILogger,
  IPublishingSiteFinding,
  IScanRun,
  IScriptCustomisationFinding,
  ISharePointProvider,
  ISiteScanner
} from '../../contracts';

/** Everything a run produced: the run record (coverage, totals, limitations) and the findings. */
export interface IRunOutput {
  run: IScanRun;
  classicPages: IClassicPageFinding[];
  publishingSites: IPublishingSiteFinding[];
  scriptCustomisations: IScriptCustomisationFinding[];
  htmlPages: IHtmlPageFinding[];
}

/** Findings only (used for checkpoints and when combining scanner results). */
export type IRunFindings = Omit<IRunOutput, 'run'>;

/** Dependencies of ScanRunner. */
export interface IScanRunnerOptions {
  /** Raw provider (Live or Mock); the runner wraps it with ScopeGuard and ThrottlingProvider. */
  provider: ISharePointProvider;
  scanners: ISiteScanner[];
  parser: IHtmlParser;
  clock: IClock;
  logger: ILogger;
  /** Where checkpoints are kept (browser: localStorage wrapper). Without it, runs cannot resume. */
  checkpointStore?: IKeyValueStore;
  engineVersion: string;
  /** Jitter source for backoff, in [0, 1); defaults to Math.random. */
  random?: () => number;
}

/** Options for ScanRunner.start. */
export interface IStartOptions {
  /**
   * 'resume' (default): continue from a checkpoint saved for the same scope, skipping
   * completed sites. 'discard': remove any such checkpoint and start afresh.
   */
  checkpoint?: 'resume' | 'discard';
}
