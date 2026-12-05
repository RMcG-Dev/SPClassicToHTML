/* Builds src/engine/demo/demoTenant.generated.ts (an IMockTenant) from the WS-B seed fixture
 * (fixtures/classic/seed) and the WS-C HTML fixtures (fixtures/html). Run: npm run demo-tenant.
 * A test checks the committed file is current. Fictitious tenant contoso.sharepoint.com only. */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const seedDir = path.join(root, 'fixtures/classic/seed');
const htmlDir = path.join(root, 'fixtures/html');
const HTML_PAGES_FEATURE = 'b35f1374-dbc0-454a-973c-2a0ab62d5afa';

function read(dir, rel) {
  return fs.readFileSync(path.join(dir, rel), 'utf8').replace(/\r\n/g, '\n');
}

function build() {
  const seed = JSON.parse(read(seedDir, 'seed-site.json'));
  const host = new URL(seed.siteUrl).origin;
  const wpFor = (sr) =>
    (seed.webParts[sr] || []).map((wp) => {
      const props = Object.assign({}, wp.properties);
      Object.keys(wp.propertyFiles || {}).forEach((k) => (props[k] = read(seedDir, wp.propertyFiles[k])));
      const out = { id: wp.id, title: wp.title, zoneId: wp.zoneId, zoneIndex: wp.zoneIndex, properties: props };
      if (wp.isClosed) out.isClosed = true;
      if (wp.hidden) out.hidden = true;
      return out;
    });

  const webs = seed.webs.map((w, wi) => {
    const lists = w.lists.map((l) => {
      const fieldSet = {};
      const items = l.items.map((it) => {
        const fields = Object.assign({}, it.fields);
        Object.keys(it.fieldFiles || {}).forEach((k) => (fields[k] = read(seedDir, it.fieldFiles[k])));
        Object.keys(fields).forEach((k) => (fieldSet[k] = true));
        let text = seed.files[it.fileRef] ? read(seedDir, seed.files[it.fileRef]) : undefined;
        const htmlFixture = path.join(htmlDir, it.fileLeafRef);
        if (/\.html?$/i.test(it.fileLeafRef) && l.info.baseTemplate === 119 && fs.existsSync(htmlFixture)) {
          text = read(htmlDir, it.fileLeafRef);
        }
        const item = {
          id: it.id,
          fileLeafRef: it.fileLeafRef,
          contentTypeId: it.contentTypeId,
          contentTypeName: it.contentTypeName,
          title: it.title,
          author: { displayName: 'Example Author', login: 'author@contoso.example' },
          editor: { displayName: 'Example Editor', login: 'editor@contoso.example' },
          created: '2019-05-01T09:00:00Z',
          modified: '2024-11-20T03:30:00Z',
          fields
        };
        if (text !== undefined) item.text = text;
        const wps = wpFor(it.fileRef);
        if (wps.length) item.webParts = wps;
        return item;
      });
      return {
        id: l.info.id,
        title: l.info.title,
        baseTemplate: l.info.baseTemplate,
        baseType: l.info.baseType,
        hidden: l.info.hidden,
        rootFolderServerRelativeUrl: l.info.rootFolderServerRelativeUrl,
        fields: Object.keys(fieldSet),
        items
      };
    });
    const features = (w.features || []).map((id) => ({ id }));
    if (wi === 0) features.push({ id: HTML_PAGES_FEATURE, displayName: 'HtmlPages' });
    return {
      id: w.info.id,
      url: w.info.url,
      title: w.info.title,
      webTemplate: w.info.webTemplate,
      uiVersion: w.info.uiVersion,
      masterUrl: w.info.masterUrl,
      customMasterUrl: w.info.customMasterUrl,
      features,
      permissions: { manageWeb: true, addAndCustomizePages: seed.customScript.state === 'allowed' },
      lists
    };
  });
  const rootWeb = webs[0];
  rootWeb.webs = webs.slice(1);

  // A modern communication site with uploaded HTML pages (low, high and hostile-text cases).
  const commsUrl = host + '/sites/Communications';
  const htmlItem = (id, file, title) => ({
    id,
    fileLeafRef: file,
    title,
    author: { displayName: 'Example Author', login: 'author@contoso.example' },
    editor: { displayName: 'Example Editor', login: 'editor@contoso.example' },
    created: '2026-11-20T01:00:00Z',
    modified: '2026-11-28T05:00:00Z',
    fields: { File_x0020_Type: file.split('.').pop() },
    text: read(htmlDir, file)
  });
  const comms = {
    id: 'c0000000-0000-4000-8000-000000000002',
    url: commsUrl,
    customScriptSafeDomains: ['learn.microsoft.com'],
    rootWeb: {
      id: 'c0000000-0000-4000-8000-0000000000a2',
      url: commsUrl,
      title: 'Communications',
      webTemplate: 'SITEPAGEPUBLISHING#0',
      features: [{ id: HTML_PAGES_FEATURE, displayName: 'HtmlPages' }],
      permissions: { manageWeb: true, addAndCustomizePages: false },
      lists: [
        {
          id: 'c1000000-0000-4000-8000-000000000119',
          title: 'Site Pages',
          baseTemplate: 119,
          rootFolderServerRelativeUrl: '/sites/Communications/SitePages',
          fields: ['ClientSideApplicationId', 'File_x0020_Type'],
          items: [
            htmlItem(1, 'clean.html', 'Team dashboard'),
            htmlItem(2, 'external-scripts.html', 'Sales chart'),
            htmlItem(3, 'hostile-ai-text.html', 'Notice board'),
            htmlItem(4, 'local-storage.html', 'Preferences')
          ]
        }
      ]
    }
  };

  // A site the signed-in user cannot read: recorded as access-denied, never silently dropped.
  const deniedUrl = host + '/sites/Finance';
  const denied = {
    id: 'd0000000-0000-4000-8000-000000000003',
    url: deniedUrl,
    accessDenied: true,
    rootWeb: { id: 'd0000000-0000-4000-8000-0000000000a3', url: deniedUrl, title: 'Finance', webTemplate: 'STS#0', lists: [] }
  };

  return {
    currentUser: { displayName: 'Example Administrator', login: 'admin@contoso.example' },
    sites: [Object.assign({ id: 'b0000000-0000-4000-8000-000000000001', url: seed.siteUrl, rootWeb }, {
      features: (seed.siteFeatures || []).map((id) => ({ id }))
    }), comms, denied]
  };
}

function render() {
  return (
    '// GENERATED by scripts/dev/build-demo-tenant.js from fixtures/classic/seed and fixtures/html. Do not edit.\n' +
    '// Fictitious demo data (contoso). Used by the web part "Demo" data source; never contacts a tenant.\n' +
    "import type { IMockTenant } from '../providers/mock/types';\n\n" +
    'export const DEMO_SITE_URLS: string[] = ' + JSON.stringify(build().sites.map((s) => s.url)) + ';\n\n' +
    'export function createDemoTenant(): IMockTenant {\n  return ' +
    JSON.stringify(build(), null, 2).replace(/\n/g, '\n  ') +
    ';\n}\n'
  );
}

module.exports = { render };
if (require.main === module) {
  const out = path.join(root, 'src/engine/demo/demoTenant.generated.ts');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, render());
  console.log('Wrote ' + out);
}
