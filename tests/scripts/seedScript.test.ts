/**
 * Static checks on scripts/SEED-TEST-SITE.ps1, scripts/CHECK-PREREQS.ps1 and LIVE-RUN-COMMANDS.txt.
 * RESET-SEED-SITE.ps1 and SCAN-ACCOUNT-ACCESS.ps1 are checked in liveKitScripts.test.ts.
 * PowerShell is not available in the build environment, so these tests read the script text and check
 * its safety structure: every write cmdlet sits inside an `if ($PSCmdlet.ShouldProcess(...)) { }` block,
 * is preceded by a target assertion in that block, and passes an explicit -Connection.
 */
import * as fs from 'fs';
import * as path from 'path';
import { WRITE_CMDLET, IWriteSite, toCodeLines, findWrites } from './psStatic';

const root = path.join(__dirname, '../..');
const seedPath = path.join(root, 'scripts/SEED-TEST-SITE.ps1');
const prereqPath = path.join(root, 'scripts/CHECK-PREREQS.ps1');
const liveRunPath = path.join(root, 'LIVE-RUN-COMMANDS.txt');
const seedContentDir = path.join(root, 'scripts/seed-content');

const seedText = fs.readFileSync(seedPath, 'utf8');
const prereqText = fs.readFileSync(prereqPath, 'utf8');
const liveRunText = fs.readFileSync(liveRunPath, 'utf8');

describe('scripts/SEED-TEST-SITE.ps1', () => {
  const writes = findWrites(seedText);
  const rawLines = seedText.split(/\r?\n/);

  it('declares SupportsShouldProcess with ConfirmImpact High', () => {
    expect(seedText).toMatch(/\[CmdletBinding\(SupportsShouldProcess\s*=\s*\$true,\s*ConfirmImpact\s*=\s*'High'\)\]/);
  });

  it('starts with the WRITE SCRIPT warning', () => {
    expect(seedText.slice(0, 400)).toContain(
      'WRITE SCRIPT - creates a NEW site collection and content. Never run against an existing site.'
    );
  });

  it('contains the expected write cmdlets (sanity check for the parser)', () => {
    const names = writes.map((w) => (WRITE_CMDLET.exec(w.raw) || [''])[0]);
    ['New-PnPTenantSite', 'Set-PnPTenantSite', 'New-PnPList', 'Add-PnPListItem', 'Add-PnPWikiPage', 'Add-PnPFile',
      'Add-PnPWebPartToWebPartPage', 'Add-PnPWebPartToWikiPage', 'Enable-PnPFeature', 'New-PnPWeb',
      'Add-PnPPublishingPage', 'Add-PnPField'].forEach((n) => expect(names).toContain(n));
  });

  it('wraps every write cmdlet in an if ($PSCmdlet.ShouldProcess(...)) block', () => {
    const unguarded = writes.filter((w) => w.guardLine === undefined).map((w) => `${w.lineNo}: ${w.raw.trim()}`);
    expect(unguarded).toEqual([]);
  });

  it('asserts the target (site or admin) inside the guard before every write', () => {
    const missing = writes
      .filter((w) => {
        const between = rawLines.slice((w.guardLine as number) - 1, w.lineNo - 1).join('\n');
        return !/Assert-(TargetSite|AdminTarget)\b/.test(between);
      })
      .map((w) => `${w.lineNo}: ${w.raw.trim()}`);
    expect(missing).toEqual([]);
  });

  it('passes an explicit -Connection to every write cmdlet', () => {
    const missing = writes.filter((w) => !/-Connection\s+\$\w+/.test(w.raw)).map((w) => `${w.lineNo}: ${w.raw.trim()}`);
    expect(missing).toEqual([]);
  });

  it('never executes Remove-PnPTenantSite (only shown in comments or strings)', () => {
    const code = toCodeLines(seedText).filter((l) => /Remove-PnPTenantSite/.test(l.code));
    expect(code).toEqual([]);
    expect(seedText).toContain('Remove-PnPTenantSite');
  });

  it('never uses -RemoveDeletedSite (which would purge a deleted site)', () => {
    expect(toCodeLines(seedText).some((l) => /-RemoveDeletedSite/.test(l.code))).toBe(false);
  });

  it('refuses the protected SharePointSearchDirectoryAgent site, case-insensitively', () => {
    expect(seedText).toMatch(/\$ProtectedSiteNames\s*=\s*@\('SharePointSearchDirectoryAgent'/);
    expect(seedText).toMatch(/IndexOf\('SharePointSearchDirectoryAgent',\s*\[StringComparison\]::OrdinalIgnoreCase\)/);
    expect(seedText).toMatch(/throw "Refused: '\$SiteName' is or contains the protected site name/);
  });

  const codeLines = toCodeLines(seedText);
  const firstCodeLine = (re: RegExp): number => {
    const hit = codeLines.find((l) => re.test(l.code));
    return hit ? hit.lineNo : -1;
  };

  it('refuses an existing site before creating anything', () => {
    const existsLine = firstCodeLine(/if \(Test-SiteExists/);
    const createLine = firstCodeLine(/^\s*New-PnPTenantSite /);
    expect(existsLine).toBeGreaterThan(0);
    expect(createLine).toBeGreaterThan(existsLine);
    expect(seedText).toMatch(/already exists\. This script only seeds a NEW site/);
  });

  it('guards the publishing step from 2027-03-01', () => {
    expect(seedText).toContain("ParseExact('2027-03-01'");
    expect(seedText).toMatch(/function Assert-PublishingAllowed/);
    ['Enable-PnPFeature', 'New-PnPWeb -Title \'Seed publishing\'', 'Add-PnPPublishingPage'].forEach((cmd) => {
      const w = writes.find((x) => x.raw.indexOf(cmd) >= 0);
      expect(w).toBeDefined();
      const between = rawLines.slice((w as IWriteSite).lineNo - 6, (w as IWriteSite).lineNo - 1).join('\n');
      expect(between).toContain('Assert-PublishingAllowed');
    });
  });

  it('allows custom script only on the new site (by -Identity $SiteUrl)', () => {
    const lines = writes.filter((w) => /Set-PnPTenantSite/.test(w.raw));
    expect(lines.length).toBe(2);
    lines.forEach((l) => expect(l.raw).toMatch(/-Identity \$SiteUrl /));
  });

  it('builds URLs only from $TenantName (no hard-coded tenant host)', () => {
    expect(seedText).toContain('"https://$TenantName.sharepoint.com$SiteServerRelativeUrl"');
    expect(seedText).toContain('"https://$TenantName-admin.sharepoint.com"');
  });

  it('adds the Round 2 seed items S10-S15 with the verified cmdlets', () => {
    const names = writes.map((w) => (WRITE_CMDLET.exec(w.raw) || [''])[0]);
    ['Set-PnPWikiPageContent', 'Set-PnPListItem', 'Set-PnPFileCheckedIn', 'Add-PnPNavigationNode', 'Set-PnPHomePage', 'Set-PnPWeb']
      .forEach((n) => expect(names).toContain(n));
    expect(seedText).toMatch(/Add-PnPWikiPage -ServerRelativePageUrl \$s10Url -Layout TwoColumns /);
    ["-ZoneId 'Header'", "-ZoneId 'LeftColumn'", "-ZoneId 'Body'"].forEach((z) => expect(seedText).toContain(z));
    ['Title', 'PublishingPageContent', 'PublishingRollupImage', 'ArticleByLine'].forEach((f) => expect(seedText).toContain(`                        ${f} = `));
    expect(seedText).toContain("Get-SeedContent 's13-xml.dwp'");
    expect(fs.readFileSync(path.join(seedContentDir, 's13-xml.dwp'), 'utf8')).toContain('Microsoft.SharePoint.WebPartPages.XmlWebPart');
    expect(seedText).toContain('Add-PnPNavigationNode -Location QuickLaunch');
    ['S10', 'S11', 'S12', 'S13', 'S14', 'S15'].forEach((s) => expect(seedText).toContain(`-Step '${s}'`));
  });

  it('keeps the 2027-03-01 guard on the S12 publishing page', () => {
    const w = writes.filter((x) => x.raw.indexOf('Add-PnPPublishingPage') >= 0);
    expect(w.length).toBe(2);
    w.forEach((x) => {
      const between = rawLines.slice(x.lineNo - 9, x.lineNo - 1).join('\n');
      expect(between).toContain('Assert-PublishingAllowed');
    });
    expect(seedText).toMatch(/if \(-not \$SkipPublishing\) \{\s*\n\s*if \(\$PSCmdlet\.ShouldProcess\(\(ConvertTo-AbsoluteUrl \$s12Url\)/);
  });

  it('changes the welcome page only with -SetEmptyWelcomePage (default off) and records the previous one', () => {
    expect(seedText).toMatch(/\[switch\]\$SetEmptyWelcomePage/);
    const home = writes.find((x) => x.raw.indexOf('Set-PnPHomePage') >= 0) as IWriteSite;
    const before = rawLines.slice(0, home.lineNo).join('\n');
    expect(before.lastIndexOf('if ($SetEmptyWelcomePage) {')).toBeGreaterThan(before.lastIndexOf('# S14 (optional)'));
    expect(seedText).toContain('PreviousHomePage = $previousHome');
    expect(home.raw).toContain("-RootFolderRelativeUrl 'SitePages/Seed-EmptyWelcome.aspx'");
  });

  it('sets the seed marker and refuses an existing site without it', () => {
    expect(seedText).toContain("$SeedMarker = 'Classic to HTML Pages seed site - safe to delete'");
    expect(seedText).toMatch(/Set-PnPWeb -Description \$SeedMarker -Connection \$siteConn/);
    expect(seedText).toMatch(/throw "Refused: \$SiteUrl does not carry the seed marker/);
    expect(seedText).toMatch(/\[switch\]\$ExistingSeedSite/);
    expect(seedText).toContain('Test-PriorManifest -Path $PriorManifestPath');
  });

  it('skips existing items in -ExistingSeedSite mode instead of overwriting them', () => {
    expect(seedText).toMatch(/function Test-AlreadyPresent/);
    expect(seedText).toMatch(/if \(-not \$ExistingSeedSite -or \$null -eq \$Connection\) \{\s*\n\s*return \$false/);
    const fileWrites = writes.filter((w) => /Add-PnPFile|Add-PnPWikiPage|New-PnPList|New-PnPWeb|Add-PnPPublishingPage|Add-PnPNavigationNode/.test(w.raw));
    const unchecked = fileWrites.filter((w) => {
      const before = rawLines.slice(Math.max(0, w.guardLine as number - 3), w.lineNo).join('\n');
      return !/Test-AlreadyPresent/.test(before);
    }).map((w) => `${w.lineNo}: ${w.raw.trim()}`);
    expect(unchecked).toEqual([]);
  });

  it('writes a version 2 seed manifest with run id, object types and unique ids, even after a failure', () => {
    expect(seedText).toContain("$ManifestSchema = 'classic-to-html-pages/seed-manifest'");
    expect(seedText).toContain('manifestVersion = 2');
    expect(seedText).toContain('seedRunId = $SeedRunId');
    expect(seedText).toContain('siteCreatedBySeed = $true');
    ['ObjectType', 'ServerRelativeUrl', 'UniqueId', 'SeedRunId', 'NavigationNodeId', 'ListId', 'WebId'].forEach((k) => expect(seedText).toContain(`${k} = `));
    const finallyAt = seedText.indexOf('\nfinally {');
    expect(finallyAt).toBeGreaterThan(0);
    expect(seedText.indexOf("Write local JSON seed manifest")).toBeGreaterThan(finallyAt);
  });

  it('labels failed and skipped rows with object type none (live run: they showed as "setting")', () => {
    expect(seedText).toMatch(/ValidateSet\([^)]*'contentUpdate', 'none'\)/);
    expect(seedText).toMatch(/\$Status\.StartsWith\('Failed'\) -or \$Status\.StartsWith\('Skipped'\)\) \{\s*\$ObjectType = 'none'/);
  });

  it('skips the S3 page, S12 and the S4 post when their subsite could not be created (live run: tenant blocks subsites)', () => {
    expect(seedText).toContain('$pubWebFailure = $_.Exception.Message');
    expect(seedText).toContain('$blogWebFailure = $_.Exception.Message');
    const s3Page = seedText.indexOf("'S3 create publishing page (ArticleLeft)'");
    expect(seedText.lastIndexOf('if ($null -ne $pubWebFailure)', s3Page)).toBeGreaterThan(seedText.indexOf('$pubWebFailure = $_.Exception.Message'));
    const s4Post = seedText.indexOf('\'S4 add blog post "Seed blog post"\'');
    expect(seedText.lastIndexOf('if ($null -ne $blogWebFailure)', s4Post)).toBeGreaterThan(seedText.indexOf('$blogWebFailure = $_.Exception.Message'));
    const s12 = seedText.indexOf("'S12 create publishing page (ArticleLeft)");
    expect(seedText.lastIndexOf('-not $SkipPublishing -and $null -ne $pubWebFailure', s12)).toBeGreaterThan(0);
  });

  it('records which cmdlets were verified', () => {
    expect(seedText).toContain('CMDLET VERIFICATION');
    expect(seedText).toContain('https://raw.githubusercontent.com/pnp/powershell/dev/documentation/');
  });
});

describe('no hard-coded tenant host', () => {
  const allowed = (token: string): boolean =>
    token.indexOf('$') >= 0 || token.indexOf('<') >= 0 || token.indexOf('{{') >= 0 || /^(contoso|contoso-admin)$/i.test(token);

  const files: string[] = [seedPath, prereqPath, liveRunPath, path.join(root, 'scripts/RESET-SEED-SITE.ps1'), path.join(root, 'scripts/SCAN-ACCOUNT-ACCESS.ps1')].concat(
    fs.readdirSync(seedContentDir).map((f) => path.join(seedContentDir, f))
  );

  it.each(files.map((f) => [path.relative(root, f)]))('%s', (rel) => {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    const hosts: string[] = [];
    const re = /([^\s'"/(]+)\.sharepoint\.com/gi;
    let m: RegExpExecArray | null = re.exec(text);
    while (m) {
      if (!allowed(m[1])) {
        hosts.push(m[0]);
      }
      m = re.exec(text);
    }
    expect(hosts).toEqual([]);
  });
});

describe('scripts/CHECK-PREREQS.ps1', () => {
  it('is read-only: no PnP cmdlets and no tenant sign-in', () => {
    const code = toCodeLines(prereqText).map((l) => l.code).join('\n');
    expect(code).not.toMatch(WRITE_CMDLET);
    expect(code).not.toMatch(/Connect-PnPOnline|Invoke-WebRequest|Invoke-RestMethod/);
  });

  it('checks PowerShell, PnP.PowerShell, Node, npm and git', () => {
    ['PSVersion', 'PnP.PowerShell', "'node'", "'npm'", "'git'", "'7.4'"].forEach((s) => expect(prereqText).toContain(s));
    expect(prereqText).toMatch(/\$major -eq 22 -and \$minor -ge 14\) -or \$major -eq 24 -or \$major -eq 26/);
  });
});

describe('LIVE-RUN-COMMANDS.txt', () => {
  const headings = liveRunText.split(/\r?\n/).filter((l) => /^L-\d+\s/.test(l));

  it('has steps L-0 to L-9', () => {
    for (let i = 0; i <= 9; i++) {
      expect(headings.some((h) => h.indexOf(`L-${i} `) === 0)).toBe(true);
    }
  });

  it('labels every step heading READ-ONLY, WRITE or LOCAL', () => {
    const unlabelled = headings.filter((h) => !/READ-ONLY|WRITE|LOCAL/.test(h));
    expect(unlabelled).toEqual([]);
  });

  it('keeps step L-0 clone/pull and the contracts-v1 placeholder', () => {
    expect(liveRunText).toContain('git clone https://github.com/RMcG-Dev/SPClassicToHTML.git');
    expect(liveRunText).toMatch(/git tag -a contracts-v1 [0-9a-f]{40} -m "Contracts v1 \(Round 1\)"/);
  });

  it('uses the test site placeholder rather than a real URL', () => {
    expect(liveRunText).toContain("$TestSiteUrl = '{{TEST_SITE_URL}}'");
  });

  it('lists HTML features by name at web and site scope in L-1 1d (F5), without -Identity', () => {
    const step = liveRunText.slice(liveRunText.indexOf('# 1d'), liveRunText.indexOf('# 1e'));
    expect(step).toContain("Get-PnPFeature -Scope Web -Connection $site | Where-Object { $_.DisplayName -like '*html*' }");
    expect(step).toContain("Get-PnPFeature -Scope Site -Connection $site | Where-Object { $_.DisplayName -like '*html*' }");
    expect(step).toContain('DisplayName may be blank');
    expect(step).toContain('b35f1374-dbc0-454a-973c-2a0ab62d5afa (UNVERIFIED');
    expect(step).not.toMatch(/Get-PnPFeature -Identity/);
  });

  it('says in L-7 7c that the safe domains endpoint may not exist (F5)', () => {
    const step = liveRunText.slice(liveRunText.indexOf('# 7c'), liveRunText.indexOf('# 7d'));
    expect(step).toContain('This endpoint may not exist; an error is a valid result - report the error text.');
  });

  it('is titled for Round 1 and Round 2 and has steps L-10 to L-17', () => {
    expect(liveRunText.split(/\r?\n/)[0]).toBe('CLASSIC TO HTML PAGES - LIVE RUN COMMANDS (Round 1 and Round 2)');
    for (let i = 10; i <= 17; i++) {
      expect(headings.some((h) => h.indexOf(`L-${i} `) === 0)).toBe(true);
    }
  });

  it('pulls main into C:\\Projects\\SPClassicToHTML and creates and pushes both contracts tags', () => {
    expect(liveRunText).toContain("Set-Location 'C:\\Projects\\SPClassicToHTML'");
    expect(liveRunText).toContain('git pull --ff-only origin main');
    expect(liveRunText).toContain('git tag -a contracts-v1 34575cf852709c6388fb263a1052745e14fc9a6b -m "Contracts v1 (Round 1)"');
    expect(liveRunText).toContain('git tag -a contracts-v2 65c9215435c8350b4d16b284cefa21006d5e346c -m "Contracts v2 (Round 2)"');
    expect(liveRunText).toContain("foreach ($tag in @('contracts-v1', 'contracts-v2'))");
    expect(liveRunText).toContain('git push origin "refs/tags/$tag"');
    const step = liveRunText.slice(liveRunText.indexOf('# 0d'), liveRunText.indexOf('# 0e'));
    expect(step).toContain('WRITE to GitHub');
  });

  it('uses only the agreed placeholders and the local variables file', () => {
    ['{{TEST_SITE_URL}}', '{{SEED_SITE_URL}}', '{{TENANT_ADMIN_URL}}', '{{ENTRA_APP_CLIENT_ID}}', '{{SCAN_ACCOUNT_UPN}}']
      .forEach((p) => expect(liveRunText).toContain(p));
    const placeholders = liveRunText.match(/\{\{[A-Z_]+\}\}/g) || [];
    const unknown = placeholders.filter((p) => ['{{TEST_SITE_URL}}', '{{SEED_SITE_URL}}', '{{TENANT_ADMIN_URL}}', '{{ENTRA_APP_CLIENT_ID}}', '{{SCAN_ACCOUNT_UPN}}'].indexOf(p) < 0);
    expect(unknown).toEqual([]);
    expect(liveRunText).toContain('. C:\\Projects\\LIVE-RUN-VARS.ps1');
    expect(liveRunText).not.toContain('c2h-local-vars');
  });

  it('matches the web part component id without braces or case (live run: Id is "{4F9CA698-...}")', () => {
    const lines = liveRunText.split(/\r?\n/).filter((l) => l.indexOf("'4f9ca698-f654-4c2d-a3f3-de407180af51'") >= 0 && /\$_\.Id/.test(l));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    lines.forEach((l) => {
      expect(l).not.toMatch(/\$_\.Id -eq/);
      expect(l).toContain(".Trim('{}') -eq");
    });
  });

  it('defines every variable the steps use in the LIVE-RUN-VARS.ps1 template (D3)', () => {
    const template = liveRunText.slice(liveRunText.indexOf('Template for C:\\Projects\\LIVE-RUN-VARS.ps1'), liveRunText.indexOf('RUN ORDER'));
    ['$TestSiteUrl', '$SeedSiteUrl', '$AdminUrl', '$ClientId', '$ScanAccount', '$SeedOwner   = $ScanAccount', '$RepoRoot', '$LocalDir', '$SeedTenant  = ([uri]$SeedSiteUrl)', '$SeedSite    = ([uri]$SeedSiteUrl)']
      .forEach((v) => expect(template).toContain(v));
  });

  it('runs L-7 7a and 7d against the SEED site, after L-8 (D1)', () => {
    const l7 = liveRunText.slice(liveRunText.indexOf('\nL-7 '), liveRunText.indexOf('\nL-8 '));
    const a = l7.slice(l7.indexOf('# 7a  '), l7.indexOf('# 7b  '));
    const d = l7.slice(l7.indexOf('# 7d  '));
    expect(a).toContain('-Connection $seed');
    expect(d).toContain('-Connection $seed');
    expect(l7).toContain('Connect-PnPOnline -Url $SeedSiteUrl');
    const order = liveRunText.slice(liveRunText.indexOf('RUN ORDER'), liveRunText.indexOf('\nL-0 '));
    expect(order.indexOf('L-8')).toBeLessThan(order.indexOf('L-7'));
  });

  it('seeds from $LocalDir by full script path, with no hard-coded tenant, site or owner (D2)', () => {
    const l8 = liveRunText.slice(liveRunText.indexOf('\nL-8 '), liveRunText.indexOf('\nL-9 '));
    expect(l8).toContain('Set-Location $LocalDir');
    expect(l8).not.toMatch(/^\$Seed(Tenant|Site|Owner)\s*=/m);
    expect(l8).not.toMatch(/^\.\\scripts\\SEED-TEST-SITE\.ps1/m);
    const calls = l8.split(/\r?\n/).filter((l) => /^& \(Join-Path \$RepoRoot 'scripts\\SEED-TEST-SITE\.ps1'\)/.test(l));
    expect(calls.length).toBe(2);
    expect(calls[0]).toMatch(/-WhatIf$/);
    expect(l8).toContain('L-12 is only needed for a site seeded with the Round 1 script');
  });

  it('marks the L-11a /Properties probe as harmless if it errors (D4)', () => {
    const l11a = liveRunText.slice(liveRunText.indexOf('# 11a'), liveRunText.indexOf('# 11b'));
    expect(l11a).toContain('may return an error; harmless');
  });

  it('has one deploy step (D5): only L-3 runs Add-PnPApp', () => {
    const adds = liveRunText.split(/\r?\n/).filter((l) => /^Add-PnPApp /.test(l));
    expect(adds.length).toBe(1);
    const l3 = liveRunText.slice(liveRunText.indexOf('\nL-3 '), liveRunText.indexOf('\nL-4 '));
    expect(l3).toContain('Add-PnPApp');
    const l13 = liveRunText.slice(liveRunText.indexOf('\nL-13 '), liveRunText.indexOf('\nL-14 '));
    expect(l13).not.toContain('Add-PnPApp');
  });

  it('runs the Round 2 scripts with -WhatIf before the real run', () => {
    [['L-12', 'SEED-TEST-SITE.ps1'], ['L-16', 'SCAN-ACCOUNT-ACCESS.ps1'], ['L-17', 'RESET-SEED-SITE.ps1']].forEach(([step, script]) => {
      const start = liveRunText.indexOf(`\n${step} `);
      const next = liveRunText.indexOf('\nL-', start + 4);
      const section = liveRunText.slice(start, next < 0 ? undefined : next);
      const calls = section.split(/\r?\n/).filter((l) => l.indexOf(script) >= 0 && /^&/.test(l));
      expect(calls.length).toBeGreaterThanOrEqual(2);
      expect(calls[0]).toMatch(/-WhatIf$/);
    });
  });

  it('covers the Round 2 probes and recipes (L-10, L-11, L-14)', () => {
    ['/_html', '/_html/llms.txt', '/_html/help.json', 'LIVE-RESULTS-R1.md'].forEach((s) => expect(liveRunText).toContain(s));
    const l11 = liveRunText.slice(liveRunText.indexOf('\nL-11 '), liveRunText.indexOf('\nL-12 '));
    expect(l11).toContain("getbytitle('Site Pages')");
    expect(l11).toContain('CustomScriptSafeDomains');
    expect(l11).toContain('an error is a valid result');
    const l14 = liveRunText.slice(liveRunText.indexOf('\nL-14 '), liveRunText.indexOf('\nL-15 '));
    ['Compare-Object $before $after', 'Get-PnPRecycleBinItem', 'Get-PnPPage', '_UIVersionString', 'W7', 'rollback manifest'].forEach((s) => expect(l14).toContain(s));
  });

  it('includes the seed expectations table S1-S15', () => {
    ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12', 'S13', 'S14', 'S15'].forEach((s) => expect(liveRunText).toContain(`| ${s} |`));
  });
});
