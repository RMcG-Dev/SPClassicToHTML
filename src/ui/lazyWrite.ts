/**
 * THE ONLY GATE to write code (F4). Nothing else in the read path may import, statically or
 * dynamically, anything under src/engine/write, src/ui/convert or src/ui/toolkit-publish.
 * Each loader refuses (and loads nothing) unless Convert mode has been switched on in Settings
 * with a typed confirmation. The dynamic import() calls make webpack emit separate chunks, so the
 * Round 1 bundle never contains write code (checked by scripts/dev/check-bundle-boundary.js).
 */
import type { IConvertModeGrant } from '../contracts';
import type * as WriteEngine from '../engine/write';
import type * as ConvertUi from './convert';
import type * as ToolkitPublishUi from './toolkit-publish';

function requireGrant(grant: IConvertModeGrant | undefined): void {
  if (!grant || grant.enabled !== true || !grant.typedConfirmation || !grant.siteCollectionUrl) {
    throw new Error('Convert mode is off; write modules are not loaded.');
  }
}

export async function loadWriteEngine(grant: IConvertModeGrant | undefined): Promise<typeof WriteEngine> {
  requireGrant(grant);
  return import(/* webpackChunkName: 'c2h-write-engine' */ '../engine/write');
}

export async function loadConvertUi(grant: IConvertModeGrant | undefined): Promise<typeof ConvertUi> {
  requireGrant(grant);
  return import(/* webpackChunkName: 'c2h-convert-ui' */ './convert');
}

export async function loadToolkitPublishUi(grant: IConvertModeGrant | undefined): Promise<typeof ToolkitPublishUi> {
  requireGrant(grant);
  return import(/* webpackChunkName: 'c2h-toolkit-publish' */ './toolkit-publish');
}
