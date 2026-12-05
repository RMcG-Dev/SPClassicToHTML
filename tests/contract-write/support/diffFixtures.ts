/** Wave item fixtures for the dry-run diff tests (contoso.sharepoint.com only). */
import type { IRollbackManifest } from '../../../src/contracts';
import type { IWaveItem } from '../../../src/contracts/modulesV2';
import { TARGET, sampleContent } from './writeProviderContract';

export type { IRollbackManifest, IWaveItem };

export const CONTRACTS_VERSION_PLACEHOLDER = '2.0.0';

export function waveItem(name: string, overrides: Partial<IWaveItem> = {}): IWaveItem {
  const pageUrl = TARGET + '/SitePages/' + name + '.aspx';
  return {
    page: {
      kind: 'classic-page',
      id: 'classic-page:' + name.toLowerCase(),
      location: { siteUrl: TARGET, webUrl: TARGET, pageUrl, serverRelativeUrl: '/sites/target/SitePages/' + name + '.aspx' },
      pageType: 'WikiPage',
      title: name,
      webParts: [],
      scriptFindingIds: [],
      notes: []
    },
    plan: {
      id: 'plan:' + name,
      pageFindingId: 'classic-page:' + name.toLowerCase(),
      sourcePageUrl: pageUrl,
      proposedTargetName: name + '-modern.aspx',
      disposition: 'AutoConvert',
      sections: [
        {
          layout: 'TwoColumn',
          columns: [
            { webParts: [{ target: 'Text', source: 'wiki-text', fidelity: 'exact', notes: [] }] },
            {
              webParts: [
                { target: 'Image', source: 'ImageWebPart', fidelity: 'close', notes: [] },
                { target: 'Text', source: 'XmlWebPart', fidelity: 'none', notes: [] }
              ]
            }
          ]
        }
      ],
      unmapped: [
        { source: 'ScriptEditorWebPart', reason: { ruleId: 'MAP-SCRIPT', text: 'Script is not converted.' } },
        { source: 'XmlWebPart', reason: { ruleId: 'MAP-REMOVED', text: 'Not available on modern pages.' } }
      ],
      fidelityNotes: [],
      metadataNotes: [],
      dryRun: true
    },
    content: sampleContent(name),
    targetWebUrl: TARGET,
    targetFolderServerRelativeUrl: '/sites/target/SitePages',
    targetFileName: name + '-modern.aspx',
    conversionNotes: [{ ruleId: 'NOTE-CONVERTED', text: 'Converted from ' + name + '.' }],
    unmapped: [{ source: 'ScriptEditorWebPart', reason: { ruleId: 'MAP-SCRIPT', text: 'Script is not converted.' } }],
    ...overrides
  };
}
