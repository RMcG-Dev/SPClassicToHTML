/** Theme tokens view (D-038): palette and semantic swatches with hex text, fonts and fallback notes. */
import * as React from 'react';
import { MessageBar, MessageBarType, mergeStyleSets, useTheme } from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type { IThemeTokens } from '../../contracts';
import { format } from '../format';
import { safeColour, tkLabel } from './toolkitModel';

const Swatches: React.FC<{ heading: string; values: Record<string, string>; testId: string }> = ({
  heading,
  values,
  testId
}) => {
  const theme = useTheme();
  const classes = React.useMemo(
    () =>
      mergeStyleSets({
        list: { listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexWrap: 'wrap', gap: 8 },
        item: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 260 },
        swatch: {
          display: 'inline-block',
          width: 32,
          height: 32,
          flexShrink: 0,
          // A visible outline so light swatches stay distinguishable (WCAG 1.4.11).
          border: '1px solid ' + theme.palette.neutralPrimary
        },
        code: { fontFamily: 'monospace' }
      }),
    [theme]
  );
  return (
    <>
      <h5>{heading}</h5>
      <ul className={classes.list} data-testid={testId}>
        {Object.keys(values).map((slot) => {
          const raw = values[slot];
          const colour = safeColour(raw);
          return (
            <li key={slot} className={classes.item}>
              <span
                className={classes.swatch}
                role="img"
                aria-label={format(strings.TkSwatchLabel, slot, colour || strings.TkInvalidColour)}
                style={colour ? { backgroundColor: colour } : undefined}
              />
              <span>
                {slot} <span className={classes.code}>{colour || strings.TkInvalidColour}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
};

export const ThemePanel: React.FC<{ tokens: IThemeTokens }> = ({ tokens }) => {
  const f = tokens.fonts;
  return (
    <div data-testid="theme-tokens">
      <p>
        {format(strings.TkThemeSource, tkLabel('ThemeSource', tokens.source))}{' '}
        {tokens.siteUrl ? format(strings.TkThemeSite, tokens.siteUrl) : ''}
      </p>
      {tokens.isInverted && <p>{strings.TkThemeInverted}</p>}
      {tokens.unavailable.length > 0 && (
        <MessageBar messageBarType={MessageBarType.warning}>
          <span>{strings.TkThemeUnavailableHeading}</span>
          <ul data-testid="theme-unavailable">
            {tokens.unavailable.map((r, i) => (
              <li key={i}>{r.text}</li>
            ))}
          </ul>
        </MessageBar>
      )}
      <Swatches heading={strings.TkPaletteHeading} values={tokens.palette} testId="theme-palette" />
      <Swatches heading={strings.TkSemanticHeading} values={tokens.semantic} testId="theme-semantic" />
      <h5>{strings.TkFontsHeading}</h5>
      <dl data-testid="theme-fonts">
        <dt>{strings.TkFontBody}</dt>
        <dd>{f.body}</dd>
        <dt>{strings.TkFontHeading}</dt>
        <dd>{f.heading}</dd>
        <dt>{strings.TkFontMonospace}</dt>
        <dd>{f.monospace}</dd>
        <dt>{strings.TkFontSizes}</dt>
        <dd>
          {[f.sizes.small, f.sizes.medium, f.sizes.large, f.sizes.xLarge, f.sizes.xxLarge, f.sizes.superLarge].join(', ')}
        </dd>
      </dl>
    </div>
  );
};
