/**
 * Which script route fits a work item (WS-J): an HTML starter for HtmlPageCandidate, an SPFx
 * scaffold for RebuildSPFx, nothing for every other disposition.
 */
import type { IWorkItem } from '../../../contracts';

export type ScriptRoute = 'html-starter' | 'spfx-scaffold' | 'none';

export function routeFor(workItem: Pick<IWorkItem, 'disposition'>): ScriptRoute {
  switch (workItem && workItem.disposition) {
    case 'HtmlPageCandidate':
      return 'html-starter';
    case 'RebuildSPFx':
      return 'spfx-scaffold';
    default:
      return 'none';
  }
}
