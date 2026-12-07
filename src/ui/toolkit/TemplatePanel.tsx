/**
 * Template picker and parameter editor. Validation follows the template's parameter definitions
 * (required, maxLength, maxItems). Generation is pure (service.generate); the result is shown as a
 * sanitised, script-free preview and offered as a download. Nothing is written to the tenant here.
 */
import * as React from 'react';
import {
  ChoiceGroup,
  DefaultButton,
  type IChoiceGroupOption,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  TextField
} from '@fluentui/react';
import * as strings from 'ClassicToHtmlPagesWebPartStrings';
import type {
  HtmlTemplateId,
  IGeneratedHtml,
  IHtmlTemplate,
  ITemplateParameterDef,
  IThemeTokens,
  IToolkitService
} from '../../contracts';
import { downloadText, MIME, safeFileName } from '../download';
import { format } from '../format';
import styles from '../components/Dashboard.module.scss';
import { withHtmlPageBom } from '../../engine/toolkit/templates';
import { SandboxPreview } from './SandboxFrame';
import {
  EMPTY_FORM,
  emptyItem,
  errorText,
  type FormErrors,
  isListKind,
  LIST_FIELDS,
  type ListKind,
  type ITemplateFormState,
  tkLabel,
  toTemplateParameters,
  validateForm
} from './toolkitModel';

export interface ITemplatePanelProps {
  service: IToolkitService;
  /** Returns the theme tokens to use (reads them for the chosen site when not read yet). */
  ensureTokens: () => Promise<IThemeTokens>;
  sanitise: (html: string) => string;
  onGenerated: (generated: IGeneratedHtml | undefined) => void;
}

interface IListEditorProps {
  def: ITemplateParameterDef;
  kind: ListKind;
  items: Record<string, string>[];
  errors: FormErrors;
  focusIndex: number | undefined;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onChange: (index: number, key: string, value: string) => void;
}

const ListEditor: React.FC<IListEditorProps> = (p) => {
  const name = String(p.def.name);
  const atMax = p.def.maxItems !== undefined && p.items.length >= p.def.maxItems;
  const itemLabel = tkLabel('ItemKind', p.kind);
  return (
    <fieldset data-testid={'list-' + name}>
      <legend>
        {p.def.label}
        {p.def.required ? ' ' + strings.TkRequiredMarker : ''}
      </legend>
      {p.def.maxItems !== undefined && <p>{format(strings.TkMaxItemsNote, p.def.maxItems)}</p>}
      {p.items.length === 0 && <p>{strings.TkListEmpty}</p>}
      {p.items.map((item, i) => (
        <div key={i} role="group" aria-label={format(strings.TkItemLabel, itemLabel, i + 1)} className={styles.section}>
          {LIST_FIELDS[p.kind].map((f, fi) => (
            <TextField
              key={f.key}
              label={tkLabel('Field', p.kind + '-' + f.key)}
              required={f.required}
              multiline={f.multiline}
              autoAdjustHeight={f.multiline}
              value={item[f.key] || ''}
              autoFocus={p.focusIndex === i && fi === 0}
              errorMessage={p.errors[name + '.' + i + '.' + f.key]}
              onChange={(_, v) => p.onChange(i, f.key, v || '')}
              data-field={name + '.' + i + '.' + f.key}
            />
          ))}
          <DefaultButton
            text={format(strings.TkRemoveItem, itemLabel, i + 1)}
            iconProps={{ iconName: 'Delete' }}
            data-action={'remove-' + name + '-' + i}
            onClick={() => p.onRemove(i)}
          />
        </div>
      ))}
      <DefaultButton
        text={format(strings.TkAddItem, itemLabel)}
        iconProps={{ iconName: 'Add' }}
        data-action={'add-' + name}
        disabled={atMax}
        onClick={p.onAdd}
      />
      {atMax && <p>{strings.TkMaxItemsReached}</p>}
      {p.errors[name] && (
        <p role="alert" data-testid={'error-' + name}>
          {p.errors[name]}
        </p>
      )}
    </fieldset>
  );
};

const GeneratedView: React.FC<{ generated: IGeneratedHtml; sanitise: (html: string) => string }> = ({
  generated,
  sanitise
}) => {
  const [dlError, setDlError] = React.useState<string | undefined>(undefined);
  return (
    <section aria-label={strings.TkGeneratedHeading} data-testid="generated">
      <h5>{strings.TkGeneratedHeading}</h5>
      <p>{format(strings.TkGeneratedFile, generated.fileName)}</p>
      {generated.warnings.length > 0 && (
        <MessageBar messageBarType={MessageBarType.warning}>
          <span>{strings.TkWarningsHeading}</span>
          <ul data-testid="generate-warnings">
            {generated.warnings.map((w, i) => (
              <li key={i}>{w.text}</li>
            ))}
          </ul>
        </MessageBar>
      )}
      <h5>{strings.TkContrastHeading}</h5>
      {generated.contrast.length === 0 ? (
        <p>{strings.TkContrastNone}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table} data-testid="contrast-table">
            <caption>{strings.TkContrastCaption}</caption>
            <thead>
              <tr>
                <th scope="col">{strings.TkContrastPair}</th>
                <th scope="col">{strings.TkContrastColours}</th>
                <th scope="col">{strings.TkContrastRatio}</th>
                <th scope="col">{strings.TkContrastRequired}</th>
                <th scope="col">{strings.TkContrastResult}</th>
              </tr>
            </thead>
            <tbody>
              {generated.contrast.map((c, i) => (
                <tr key={i}>
                  <th scope="row">{c.pair}</th>
                  <td>{c.foreground + ' / ' + c.background}</td>
                  <td>{typeof c.ratio === 'number' && isFinite(c.ratio) ? c.ratio.toFixed(2) + ':1' : '-'}</td>
                  <td>{c.required + ':1'}</td>
                  <td>{c.passes ? strings.TkPass : strings.TkFail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h5>{strings.TkPreviewHeading}</h5>
      <SandboxPreview html={generated.html} sanitise={sanitise} title={format(strings.TkPreviewTitle, generated.fileName)} />
      <div className={styles.controls}>
        <DefaultButton
          text={strings.TkDownloadHtml}
          iconProps={{ iconName: 'Download' }}
          data-action="download-generated"
          onClick={() => {
            try {
              setDlError(undefined);
              // Site Pages HTML is UTF-8 WITH a BOM (tenant /_html guidance); the preview keeps the html without it.
              downloadText(safeFileName(generated.fileName), withHtmlPageBom(generated.html), MIME.html);
            } catch (e) {
              setDlError(format(strings.TkDownloadFailed, errorText(e)));
            }
          }}
        />
      </div>
      {dlError && <MessageBar messageBarType={MessageBarType.error}>{dlError}</MessageBar>}
    </section>
  );
};

export const TemplatePanel: React.FC<ITemplatePanelProps> = ({ service, ensureTokens, sanitise, onGenerated }) => {
  const templates = React.useMemo<IHtmlTemplate[]>(() => {
    try {
      return service.listTemplates();
    } catch {
      return [];
    }
  }, [service]);
  const [templateId, setTemplateId] = React.useState<HtmlTemplateId | undefined>(
    templates.length ? templates[0].id : undefined
  );
  const [form, setForm] = React.useState<ITemplateFormState>(EMPTY_FORM);
  const [attempted, setAttempted] = React.useState(false);
  const [focus, setFocus] = React.useState<{ kind: ListKind; index: number } | undefined>(undefined);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>(undefined);
  const [generated, setGenerated] = React.useState<IGeneratedHtml | undefined>(undefined);

  const template = templates.filter((t) => t.id === templateId)[0];
  const errors = template ? validateForm(template, form, attempted) : {};
  const errorCount = Object.keys(errors).length;

  const setText = (name: string, value: string): void => setForm((f) => ({ ...f, text: { ...f.text, [name]: value } }));
  const updateList = (kind: ListKind, fn: (items: Record<string, string>[]) => Record<string, string>[]): void =>
    setForm((f) => ({ ...f, [kind]: fn((f[kind] as unknown as Record<string, string>[]).slice()) }));

  const options: IChoiceGroupOption[] = templates.map((t) => ({ key: t.id, text: t.name }));

  const clearResult = (): void => {
    setGenerated(undefined);
    onGenerated(undefined);
  };

  const generate = async (): Promise<void> => {
    if (!template) return;
    setAttempted(true);
    setError(undefined);
    if (Object.keys(validateForm(template, form, true)).length > 0) {
      setError(strings.TkFixErrors);
      return;
    }
    setBusy(true);
    try {
      const tokens = await ensureTokens();
      const result = service.generate(template.id, toTemplateParameters(template, form), tokens);
      setGenerated(result);
      onGenerated(result);
    } catch (e) {
      setError(format(strings.TkGenerateFailed, errorText(e)));
      clearResult();
    } finally {
      setBusy(false);
    }
  };

  if (templates.length === 0) return <p>{strings.TkNoTemplates}</p>;

  return (
    <div data-testid="template-panel">
      <ChoiceGroup
        label={strings.TkTemplateChoiceLabel}
        options={options}
        selectedKey={templateId}
        onChange={(_, o) => {
          if (!o) return;
          setTemplateId(o.key as HtmlTemplateId);
          setAttempted(false);
          clearResult();
        }}
      />
      {template && <p data-testid="template-description">{template.description}</p>}
      {template && (
        <form
          aria-label={strings.TkParametersHeading}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            generate().catch(() => undefined);
          }}
        >
          <h5>{strings.TkParametersHeading}</h5>
          {template.parameters.map((def) => {
            const name = String(def.name);
            if (isListKind(def.kind)) {
              const kind = def.kind;
              return (
                <ListEditor
                  key={name}
                  def={def}
                  kind={kind}
                  items={form[kind] as unknown as Record<string, string>[]}
                  errors={errors}
                  focusIndex={focus && focus.kind === kind ? focus.index : undefined}
                  onAdd={() => {
                    const next = (form[kind] as unknown[]).length;
                    updateList(kind, (items) => items.concat([emptyItem(kind) as unknown as Record<string, string>]));
                    setFocus({ kind, index: next });
                  }}
                  onRemove={(i) => {
                    updateList(kind, (items) => items.filter((_, n) => n !== i));
                    setFocus(undefined);
                  }}
                  onChange={(i, key, value) =>
                    updateList(kind, (items) => items.map((it, n) => (n === i ? { ...it, [key]: value } : it)))
                  }
                />
              );
            }
            const value = form.text[name] || '';
            return (
              <TextField
                key={name}
                label={def.label}
                required={def.required}
                multiline={def.kind === 'multiline'}
                autoAdjustHeight={def.kind === 'multiline'}
                type={def.kind === 'url' ? 'url' : 'text'}
                value={value}
                description={def.maxLength !== undefined ? format(strings.TkLengthCounter, value.length, def.maxLength) : undefined}
                errorMessage={errors[name]}
                onChange={(_, v) => setText(name, v || '')}
                data-field={name}
              />
            );
          })}
          <div className={styles.controls}>
            <PrimaryButton
              text={busy ? strings.TkGenerating : strings.TkGenerate}
              type="submit"
              data-action="generate"
              disabled={busy}
            />
          </div>
          {attempted && errorCount > 0 && (
            <p role="alert" data-testid="form-error-count">
              {format(strings.TkErrorCount, errorCount)}
            </p>
          )}
        </form>
      )}
      {error && (
        <MessageBar messageBarType={MessageBarType.error} data-testid="generate-error">
          {error}
        </MessageBar>
      )}
      {generated && <GeneratedView generated={generated} sanitise={sanitise} />}
    </div>
  );
};
