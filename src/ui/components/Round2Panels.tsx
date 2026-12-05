/**
 * Lazily loaded Round 2 panels. The toolkit is plain lazy loading; the Convert tab and the toolkit
 * upload section come from the host, which loads them through src/ui/lazyWrite.ts only when Convert
 * mode has a valid grant. No write code is imported here (tests/boundary).
 */
import * as React from 'react';
import { MessageBar, MessageBarType, Spinner } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IAssessmentResult } from '../../contracts';
import type { IRound2Host, IToolkitUploadSlotContext } from '../round2';
import type { IConvertModeState } from '../settings-convert';

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function useLoaded<T>(load: () => Promise<T>, key: unknown): { value?: T; error?: string } {
  const [state, setState] = React.useState<{ value?: T; error?: string }>({});
  React.useEffect(() => {
    let live = true;
    setState({});
    load().then(
      (value) => live && setState({ value }),
      (e) => live && setState({ error: errorText(e) })
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

const Loading: React.FC = () => <Spinner label={strings.Round2Loading} ariaLive="polite" />;

const Failed: React.FC<{ error: string }> = ({ error }) => (
  <MessageBar messageBarType={MessageBarType.error} role="alert">
    {strings.Round2LoadFailed} {error}
  </MessageBar>
);

export const ToolkitPanel: React.FC<{
  host: IRound2Host;
  convert: IConvertModeState;
  getAssessment: () => IAssessmentResult | undefined;
}> = ({ host, convert, getAssessment }) => {
  const toolkit = useLoaded(() => host.loadToolkit(getAssessment), host);
  const on = !!convert.grant;
  const publish = useLoaded(
    () => (on ? host.loadToolkitPublish(convert) : Promise.resolve(undefined)),
    on ? convert.grant : 'off'
  );
  if (toolkit.error) return <Failed error={toolkit.error} />;
  if (!toolkit.value) return <Loading />;
  const slot =
    on && publish.value ? (ctx: IToolkitUploadSlotContext) => publish.value && publish.value.renderUpload(ctx) : undefined;
  return (
    <>
      {on && publish.error && <Failed error={publish.error} />}
      {toolkit.value.render(slot)}
    </>
  );
};

export const ConvertPanel: React.FC<{
  host: IRound2Host;
  convert: IConvertModeState;
  getAssessment: () => IAssessmentResult | undefined;
}> = ({ host, convert, getAssessment }) => {
  const loaded = useLoaded(() => host.loadConvert(convert, getAssessment), convert);
  if (loaded.error) return <Failed error={loaded.error} />;
  if (!loaded.value) return <Loading />;
  return loaded.value.render();
};
