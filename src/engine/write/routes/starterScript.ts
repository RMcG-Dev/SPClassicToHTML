/**
 * Inline script skeletons for HTML starter files (WS-J). These are FIXED strings: no tenant
 * data is ever placed inside a <script> element (A6). The skeletons make no network requests,
 * use no storage and no dynamic code, and write text with textContent only, which matches the
 * HTML page sandbox (FINDINGS F-10: iframe sandbox allow-scripts, CSP connect-src 'none').
 */

const COMMON_HEAD = `(function () {
  'use strict';

  // Status line shown to people using the page (announced politely by screen readers).
  var statusEl = document.getElementById('starter-status');
  function setStatus(text) {
    if (statusEl) {
      statusEl.textContent = String(text);
    }
  }

  // Helper: create an element with plain text content (never parse text as HTML).
  function el(tag, text) {
    var node = document.createElement(tag);
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }
`;

const COMMON_TAIL = `})();
`;

/** Skeleton for scripts that only changed the page display (and for unknown or unsupported scripts). */
export const STATIC_SCRIPT = `${COMMON_HEAD}
  // TODO: Recreate the behaviour listed under "Requirements" using plain inline code.
  //       The original script code was not copied; rebuild it from the requirements.
  // TODO: Keep to what the HTML page sandbox allows: no network requests, no external
  //       scripts or stylesheets, no browser storage, no dynamic code. Use textContent.
  // TODO: Remove the Requirements, Data and To do sections before publishing.
  function render() {
    var container = document.getElementById('starter-content');
    if (!container) {
      return;
    }
    // TODO: Replace this placeholder with the page content.
    container.appendChild(el('p', 'Placeholder content. Replace it with the page content.'));
  }

  render();
  setStatus('Starter page loaded. No data connection is configured.');
${COMMON_TAIL}`;

/**
 * Skeleton for list or Excel data through the LiveData manifest (PARTLY VERIFIED, D-042).
 * The host is reported to inject window.__LD_RESULTS__[spItemUrl] = { format, content, error }.
 */
export const LIVEDATA_SCRIPT = `${COMMON_HEAD}
  // TODO: Recreate the behaviour listed under "Requirements" using plain inline code.
  //       The original script code was not copied; rebuild it from the requirements.
  // TODO: PARTLY VERIFIED - the LiveData manifest and window.__LD_RESULTS__ come from
  //       Microsoft's sharepoint-html repository. Check them against your tenant's
  //       /_html/llms.txt before relying on them, and adjust this code if they differ.
  // TODO: Un-comment the manifest example near the end of the page and replace
  //       {webUrl}, {listId} and the column names; then use the same key below.
  var LIST_KEY = 'list:{webUrl}/{listId}';
  var MAX_ROWS = 500;

  // Returns the injected result for one manifest entry, or null when there is none.
  function readLiveData(key) {
    if (typeof window === 'undefined') {
      return null;
    }
    var all = window.__LD_RESULTS__;
    if (typeof all !== 'object' || all === null) {
      return null;
    }
    if (!Object.prototype.hasOwnProperty.call(all, key)) {
      return null;
    }
    var result = all[key];
    return typeof result === 'object' && result !== null ? result : null;
  }

  // Renders list rows ({ headers, rows } as a JSON string) as an accessible table.
  // Data is untrusted: every value is written with textContent.
  function renderListRows(key, container) {
    if (!container) {
      return;
    }
    var result = readLiveData(key);
    if (!result) {
      setStatus('No list data is available yet. Configure the LiveData manifest (see To do).');
      return;
    }
    if (result.error) {
      setStatus('The list data could not be loaded (' + String(result.error) + ').');
      return;
    }
    if (result.format !== 'rows' || typeof result.content !== 'string') {
      setStatus('The list data arrived in an unexpected format.');
      return;
    }
    var data;
    try {
      data = JSON.parse(result.content);
    } catch (e) {
      setStatus('The list data could not be read.');
      return;
    }
    if (typeof data !== 'object' || data === null || !Array.isArray(data.headers) || !Array.isArray(data.rows)) {
      setStatus('The list data arrived in an unexpected format.');
      return;
    }
    var table = el('table');
    table.appendChild(el('caption', 'List items'));
    var thead = el('thead');
    var headRow = el('tr');
    data.headers.forEach(function (h) {
      var th = el('th', h);
      th.setAttribute('scope', 'col');
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);
    var tbody = el('tbody');
    data.rows.slice(0, MAX_ROWS).forEach(function (row) {
      var tr = el('tr');
      data.headers.forEach(function (h, i) {
        var value = Array.isArray(row) ? row[i] : (typeof row === 'object' && row !== null ? row[h] : '');
        tr.appendChild(el('td', value === undefined || value === null ? '' : value));
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
    setStatus('Showing ' + Math.min(data.rows.length, MAX_ROWS) + ' of ' + data.rows.length + ' items.');
  }

  renderListRows(LIST_KEY, document.getElementById('starter-content'));
${COMMON_TAIL}`;

/**
 * Commented-out LiveData manifest example (HTML comment). Placeholders only: no tenant data
 * is written here, so the comment cannot be broken out of.
 */
export const LIVEDATA_MANIFEST_COMMENT = `<!--
  LiveData manifest example. PARTLY VERIFIED: confirm the format against your tenant's
  /_html/llms.txt before use (it is the authoritative, tenant-specific guidance).
  To use it: remove the comment markers around the element below, replace {webUrl} with the
  site URL, {listId} with the list ID (a GUID from the list settings) and the select entries
  with the list's INTERNAL column names. Use the same spItemUrl as LIST_KEY in the script.

  <script type="application/json" class="ka-livedata-manifest">
  [
    {
      "kind": "list",
      "spItemUrl": "list:{webUrl}/{listId}",
      "webUrl": "{webUrl}",
      "listId": "{listId}",
      "select": ["Title", "{InternalColumnName}"]
    }
  ]
  </script>
-->`;
