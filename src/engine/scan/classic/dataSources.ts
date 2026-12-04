/**
 * Classification of SharePoint data endpoints referenced by a script (static analysis only).
 * HTML pages can read live data from SharePoint lists and Excel (CSV partly verified), but
 * cannot make other SharePoint REST or outbound calls (FINDINGS F-02).
 */

export type EndpointScope = 'lists' | 'excel' | 'csv' | 'broader';

export interface IEndpointClassification {
  scope: EndpointScope;
  /** Plain-language name of the data source, for example "list 'SeedTasks'" or "Excel file 'Budget.xlsx'". */
  sourceName?: string;
  /** Short label of the endpoint family for signals, for example 'search' or 'siteusers'. */
  family: string;
}

/** Path parts allowed after a list selector for the endpoint to count as list data. */
const LIST_DATA_REMAINDER = /^(\/(items(\(\d*\))?|fields|views|getitems|renderlistdataasstream|getitembyid\(\d*\)|items\/getbyid\(\d*\))(\/.*)?)?(\?.*)?$/i;

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function lastSegment(path: string): string {
  const parts = path.split('/').filter((p) => p.length > 0);
  return parts.length ? parts[parts.length - 1] : path;
}

/**
 * Classify one SharePoint endpoint reference (relative or absolute, possibly a fragment of a
 * concatenated URL). Returns undefined when the text is not a SharePoint data endpoint.
 */
export function classifySharePointEndpoint(reference: string): IEndpointClassification | undefined {
  const ref = safeDecode(reference);
  const lower = ref.toLowerCase();

  const excel = /_vti_bin\/excelrest\.aspx\/(.*?\.(xlsx|xlsm|xlsb|xls))/i.exec(ref);
  if (lower.indexOf('_vti_bin/excelrest.aspx') >= 0) {
    return { scope: 'excel', family: 'excel-rest', sourceName: excel ? "Excel file '" + lastSegment(excel[1]) + "'" : 'an Excel workbook' };
  }
  const listData = /_vti_bin\/listdata\.svc\/([^/?(]+)/i.exec(ref);
  if (lower.indexOf('_vti_bin/listdata.svc') >= 0) {
    return { scope: 'lists', family: 'listdata', sourceName: listData ? "list '" + listData[1] + "'" : undefined };
  }
  if (lower.indexOf('_vti_bin/lists.asmx') >= 0) {
    return { scope: 'lists', family: 'lists-soap' };
  }
  if (lower.indexOf('_vti_bin/') >= 0) {
    const svc = /_vti_bin\/([^/?]+)/i.exec(ref);
    return { scope: 'broader', family: svc ? svc[1].toLowerCase() : 'vti_bin' };
  }

  const apiIdx = lower.indexOf('_api/');
  if (apiIdx < 0) {
    if (/\/_api$/.test(lower)) return { scope: 'broader', family: 'api' };
    return undefined;
  }
  const rest = ref.substring(apiIdx + 5);

  // List selectors: web/lists/getbytitle('X'), web/lists(guid'..'), lists/getbytitle, web/getlist('/url'), web/getlistbyurl
  const selector =
    /^(?:web\/)?lists\/getbytitle\((?:'((?:[^']|'')*)'?|"([^"]*)"?)?\)?/i.exec(rest) ||
    /^(?:web\/)?lists\((?:guid)?'?([0-9a-f-]*)'?\)?/i.exec(rest) ||
    /^(?:web\/)?lists\/getbyid\('?([0-9a-f-]*)'?\)?/i.exec(rest) ||
    /^web\/getlist(?:byurl)?\((?:@\w+|'([^']*)'?)?\)?/i.exec(rest);
  if (selector) {
    const remainder = rest.substring(selector[0].length);
    const fragmentEnds = selector[0].length === rest.length; // concatenated: the rest is built at run time
    if (fragmentEnds || LIST_DATA_REMAINDER.test(remainder)) {
      const raw = (selector[1] || selector[2] || '').replace(/''/g, "'");
      let name: string | undefined;
      if (/getlist/i.test(selector[0])) name = raw ? "list '" + lastSegment(raw) + "'" : undefined;
      else if (/getbytitle/i.test(selector[0])) name = raw ? "list '" + raw + "'" : undefined;
      else name = raw ? 'list with id ' + raw : undefined;
      return { scope: 'lists', family: 'lists', sourceName: name };
    }
    return { scope: 'broader', family: 'list-' + (remainder.replace(/^\//, '').split(/[/(?]/)[0] || 'metadata').toLowerCase() };
  }
  const family = rest.split(/[/(?]/)[0].toLowerCase() || 'api';
  if (family === 'web') {
    const second = rest.split('/')[1];
    return { scope: 'broader', family: 'web' + (second ? '/' + second.split(/[(?]/)[0].toLowerCase() : '') };
  }
  return { scope: 'broader', family };
}

/** Data file (Excel or CSV) referenced by a path, or undefined. */
export function classifyDataFile(reference: string): IEndpointClassification | undefined {
  const path = safeDecode(reference.split(/[?#]/)[0]);
  if (/\.(xlsx|xlsm|xlsb|xls)$/i.test(path)) return { scope: 'excel', family: 'excel-file', sourceName: "Excel file '" + lastSegment(path) + "'" };
  if (/\.csv$/i.test(path)) return { scope: 'csv', family: 'csv-file', sourceName: "CSV file '" + lastSegment(path) + "'" };
  return undefined;
}
