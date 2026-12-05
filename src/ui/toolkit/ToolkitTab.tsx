/**
 * HTML TOOLKIT tab (Round 2, WS-O). Read path only: reads theme tokens, generates template HTML in
 * memory, previews it in the sandbox and runs pre-publish checks. Uploading is a separate, lazily
 * loaded write component (src/ui/toolkit-publish) that the host passes in through `uploadSlot`
 * only when Convert mode is on; this file never imports it.
 */
import * as React from 'react';
import { DefaultButton, MessageBar, MessageBarType, TextField } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IGeneratedHtml, IThemeTokens, IToolkitService } from '../../contracts';
import { format } from '../format';
import styles from '../components/Dashboard.module.scss';
import { CheckPanel } from './CheckPanel';
import { TemplatePanel } from './TemplatePanel';
import { ThemePanel } from './ThemePanel';
import { errorText, isHttpsUrl } from './toolkitModel';

/** What the upload slot receives: the latest generated file (if any) and the chosen site. */
export interface IToolkitUploadContext {
  file: { fileName: string; html: string } | undefined;
  webUrl: string;
}

export interface IToolkitTabProps {
  service: IToolkitService;
  /** Absolute URL of the site hosting the web part (default for every site field). */
  currentSiteUrl: string;
  /** Sanitiser applied to every preview (WS-N sanitiseForAudit in the product). */
  sanitise: (html: string) => string;
  /**
   * Upload section content, supplied by the host only when Convert mode is on (it renders the lazily
   * loaded UploadToSitePages). When absent the tab explains that uploading needs Convert mode.
   */
  uploadSlot?: (ctx: IToolkitUploadContext) => React.ReactNode;
}

export const ToolkitTab: React.FC<IToolkitTabProps> = ({ service, currentSiteUrl, sanitise, uploadSlot }) => {
  const [siteUrl, setSiteUrl] = React.useState(currentSiteUrl);
  const [tokens, setTokens] = React.useState<IThemeTokens | undefined>(undefined);
  const [themeBusy, setThemeBusy] = React.useState(false);
  const [themeError, setThemeError] = React.useState<string | undefined>(undefined);
  const [generated, setGenerated] = React.useState<IGeneratedHtml | undefined>(undefined);
  const uid = React.useId();
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const siteError = siteUrl && !isHttpsUrl(siteUrl) ? strings.TkUrlInvalid : undefined;

  const readTheme = async (): Promise<IThemeTokens> => {
    setThemeBusy(true);
    setThemeError(undefined);
    try {
      const t = await service.getThemeTokens(siteUrl.trim() || undefined);
      if (mounted.current) setTokens(t);
      return t;
    } catch (e) {
      if (mounted.current) setThemeError(format(strings.TkThemeFailed, errorText(e)));
      throw e;
    } finally {
      if (mounted.current) setThemeBusy(false);
    }
  };

  const ensureTokens = (): Promise<IThemeTokens> => (tokens ? Promise.resolve(tokens) : readTheme());

  return (
    <div data-testid="toolkit-tab">
      <section className={styles.section} aria-labelledby={uid + '-theme'}>
        <h3 id={uid + '-theme'}>{strings.TkThemeHeading}</h3>
        <p>{strings.TkThemeIntro}</p>
        <TextField
          label={strings.TkSiteUrlLabel}
          value={siteUrl}
          errorMessage={siteError}
          onChange={(_, v) => {
            setSiteUrl(v || '');
            setTokens(undefined);
          }}
          data-field="theme-site-url"
        />
        <div className={styles.controls}>
          <DefaultButton
            text={themeBusy ? strings.TkReadingTheme : strings.TkReadTheme}
            iconProps={{ iconName: 'Color' }}
            data-action="read-theme"
            disabled={themeBusy || !!siteError}
            onClick={() => {
              readTheme().catch(() => undefined);
            }}
          />
        </div>
        {themeError && (
          <MessageBar messageBarType={MessageBarType.error} data-testid="theme-error">
            {themeError}
          </MessageBar>
        )}
        {tokens && <ThemePanel tokens={tokens} />}
      </section>

      <section className={styles.section} aria-labelledby={uid + '-template'}>
        <h3 id={uid + '-template'}>{strings.TkTemplateHeading}</h3>
        <p>{strings.TkTemplateIntro}</p>
        <TemplatePanel service={service} ensureTokens={ensureTokens} sanitise={sanitise} onGenerated={setGenerated} />
      </section>

      <section className={styles.section} aria-labelledby={uid + '-check'}>
        <h3 id={uid + '-check'}>{strings.TkCheckHeading}</h3>
        <p>{strings.TkCheckIntro}</p>
        <CheckPanel service={service} defaultWebUrl={currentSiteUrl} tokens={tokens} />
      </section>

      <section className={styles.section} aria-labelledby={uid + '-upload'} data-testid="upload-section">
        <h3 id={uid + '-upload'}>{strings.TkUploadHeading}</h3>
        {uploadSlot ? (
          uploadSlot({
            file: generated ? { fileName: generated.fileName, html: generated.html } : undefined,
            webUrl: siteUrl.trim()
          })
        ) : (
          <MessageBar messageBarType={MessageBarType.info} data-testid="upload-needs-convert">
            {strings.TkUploadNeedsConvert}
          </MessageBar>
        )}
      </section>
    </div>
  );
};
