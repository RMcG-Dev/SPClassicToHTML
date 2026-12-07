/**
 * IToolkitPublishService (Phase 2 wiring). WRITE PATH: loaded only via src/ui/lazyWrite.ts in Convert
 * mode. Uploads go through the write provider (allow-list, never overwrite, approval bound to the content
 * hash, refusal when Allow HTML files is known off, D-041). Every upload is kept for the manifest (W6).
 */
import {
  type AbsoluteUrl,
  type ICreatedObject,
  type IHtmlPagesSettings,
  type IRollbackManifest,
  type IToolkitPublishService,
  type IUploadApproval,
  type IWritableSharePointProvider,
  CONTRACTS_VERSION,
  stableHash
} from '../../contracts';
import { createdForReviewOf, sitePagesFolder } from '../../engine/write';

export class ToolkitPublishService implements IToolkitPublishService {
  private readonly _provider: IWritableSharePointProvider;
  private readonly _now: () => string;
  private readonly _runId: string;
  private readonly _created: ICreatedObject[] = [];

  public constructor(provider: IWritableSharePointProvider, now?: () => string) {
    this._provider = provider;
    this._now = now || ((): string => new Date().toISOString());
    this._runId = 'tk-' + stableHash(this._now());
  }

  public getHtmlFilesState(webUrl: AbsoluteUrl): Promise<IHtmlPagesSettings> {
    return this._provider.getHtmlFilesState(webUrl);
  }

  public async upload(input: { webUrl: AbsoluteUrl; fileName: string; html: string; approval: IUploadApproval }): Promise<ICreatedObject> {
    let created: ICreatedObject;
    try {
      created = await this._provider.uploadFile({
        runId: this._runId,
        webUrl: input.webUrl,
        folderServerRelativeUrl: sitePagesFolder(input.webUrl),
        fileName: input.fileName,
        content: input.html,
        approval: input.approval
      });
    } catch (e) {
      // A page item created before the failure stays in Site Pages: list it for a person to review.
      const forReview = createdForReviewOf(e);
      if (forReview) this._created.push(forReview);
      throw e;
    }
    this._created.push(created);
    return created;
  }

  public getManifest(): IRollbackManifest {
    return {
      schema: 'classic-to-html-pages/rollback-manifest',
      contractsVersion: CONTRACTS_VERSION,
      runId: this._runId,
      generatedAt: this._now(),
      label: 'keep in-tenant',
      entries: this._created.map((c) => ({ ...c, runId: this._runId }))
    };
  }
}
