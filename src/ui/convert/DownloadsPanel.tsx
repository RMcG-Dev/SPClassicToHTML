/**
 * Wave downloads (W6): the rollback manifest first and prominently, then the redirect map,
 * reconciliation report and run JSON. Content comes from IConvertService.getDownloads and is
 * handed to the Round 1 client-side download helper (Blob + object URL, no network).
 */
import * as React from 'react';
import { DefaultButton, MessageBar, MessageBarType, PrimaryButton } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IDownload } from '../../contracts';
import { safeFileName } from '../download';
import { format } from '../format';
import styles from '../components/Dashboard.module.scss';

export type DownloadFn = (fileName: string, text: string, mimeType: string) => void;

export function isManifestDownload(d: IDownload): boolean {
  return /manifest/i.test(d.fileName);
}

/** Only these MIME types are offered; anything else is downloaded as plain text. */
const ALLOWED_MIME = /^(application\/json|text\/csv|text\/html|text\/plain)(;\s*charset=utf-8)?$/i;

export function safeMime(mimeType: string): string {
  return ALLOWED_MIME.test((mimeType || '').trim()) ? mimeType.trim() : 'text/plain;charset=utf-8';
}

export interface IDownloadsPanelProps {
  downloads: IDownload[];
  download: DownloadFn;
  /** Called after the manifest was downloaded (the tab remembers it for the reminder). */
  onManifestDownloaded?: () => void;
  manifestDownloaded: boolean;
}

export const DownloadsPanel: React.FC<IDownloadsPanelProps> = ({ downloads, download, onManifestDownloaded, manifestDownloaded }) => {
  const manifests = downloads.filter(isManifestDownload);
  const others = downloads.filter((d) => !isManifestDownload(d));
  const save = (d: IDownload): void => {
    download(safeFileName(d.fileName), d.content, safeMime(d.mimeType));
    if (isManifestDownload(d) && onManifestDownloaded) onManifestDownloaded();
  };
  return (
    <section className={styles.section} aria-label={strings.CvDownloadsHeading} data-testid="downloads">
      <h4>{strings.CvDownloadsHeading}</h4>
      {downloads.length === 0 ? (
        <p>{strings.CvDownloadsEmpty}</p>
      ) : (
        <>
          {manifests.length > 0 && (
            <MessageBar
              messageBarType={manifestDownloaded ? MessageBarType.success : MessageBarType.severeWarning}
              data-testid="manifest-warning"
            >
              {manifestDownloaded ? strings.CvManifestSaved : strings.CvManifestRequired}
            </MessageBar>
          )}
          <div className={styles.controls}>
            {manifests.map((d, i) => (
              <PrimaryButton
                key={'m' + i}
                iconProps={{ iconName: 'Download' }}
                text={format(strings.CvDownloadManifest, safeFileName(d.fileName))}
                onClick={() => save(d)}
                data-action="download-manifest"
              />
            ))}
            {others.map((d, i) => (
              <DefaultButton
                key={'o' + i}
                iconProps={{ iconName: 'Download' }}
                text={format(strings.CvDownloadFile, safeFileName(d.fileName))}
                onClick={() => save(d)}
                data-action="download-other"
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
};
