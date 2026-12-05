/**
 * Static checks on the Round 2 live kit scripts: scripts/RESET-SEED-SITE.ps1 and
 * scripts/SCAN-ACCOUNT-ACCESS.ps1. PowerShell is not available in the build environment, so these
 * tests read the script text (see psStatic.ts) and check the safety structure: SupportsShouldProcess,
 * every write cmdlet inside an `if ($PSCmdlet.ShouldProcess(...)) { }` block with a target assertion
 * before it and an explicit -Connection, the refusals, typed confirmations and logs.
 */
import * as fs from 'fs';
import * as path from 'path';
import { WRITE_CMDLET, IWriteSite, toCodeLines, findWrites } from './psStatic';

const root = path.join(__dirname, '../..');
const resetText = fs.readFileSync(path.join(root, 'scripts/RESET-SEED-SITE.ps1'), 'utf8');
const accessText = fs.readFileSync(path.join(root, 'scripts/SCAN-ACCOUNT-ACCESS.ps1'), 'utf8');

const cmdletName = (w: IWriteSite): string => (WRITE_CMDLET.exec(w.raw) || [''])[0];
const codeOf = (text: string): string => toCodeLines(text).map((l) => l.code).join('\n');

/** Checks shared by every WRITE script. */
function describeWriteScript(name: string, text: string, expectedWrites: string[], assertPattern: RegExp): void {
  describe(`${name} (common write-script rules)`, () => {
    const writes = findWrites(text);
    const rawLines = text.split(/\r?\n/);

    it('declares SupportsShouldProcess with ConfirmImpact High', () => {
      expect(text).toMatch(/\[CmdletBinding\(SupportsShouldProcess\s*=\s*\$true,\s*ConfirmImpact\s*=\s*'High'\)\]/);
    });

    it('starts with a WRITE SCRIPT label', () => {
      expect(text.slice(0, 300)).toContain('WRITE SCRIPT - ');
    });

    it('contains the expected write cmdlets (sanity check for the parser)', () => {
      const names = writes.map(cmdletName);
      expectedWrites.forEach((n) => expect(names).toContain(n));
    });

    it('wraps every Remove-/Add-/Set-/New-PnP (and other write) call in an if ($PSCmdlet.ShouldProcess(...)) block', () => {
      const unguarded = writes.filter((w) => w.guardLine === undefined).map((w) => `${w.lineNo}: ${w.raw.trim()}`);
      expect(unguarded).toEqual([]);
    });

    it('asserts the target inside the guard before every write', () => {
      const missing = writes
        .filter((w) => !assertPattern.test(rawLines.slice((w.guardLine as number) - 1, w.lineNo - 1).join('\n')))
        .map((w) => `${w.lineNo}: ${w.raw.trim()}`);
      expect(missing).toEqual([]);
    });

    it('passes an explicit -Connection to every write cmdlet', () => {
      const missing = writes.filter((w) => !/-Connection\s+\$\w+/.test(w.raw)).map((w) => `${w.lineNo}: ${w.raw.trim()}`);
      expect(missing).toEqual([]);
    });

    it('never deletes a site collection or purges a recycle bin', () => {
      const code = codeOf(text);
      expect(code).not.toMatch(/Remove-PnPTenantSite|Clear-PnPRecycleBinItem|Clear-PnPTenantRecycleBinItem|Remove-PnPTenantDeletedSite|-RemoveDeletedSite/);
    });

    it('contains no plain-text secrets or real tenant identifiers', () => {
      expect(text).not.toMatch(/client_?secret|password\s*=|-ClientSecret|-CertificatePassword|BEGIN (RSA )?PRIVATE KEY/i);
      // GUIDs other than the all-zero example and well-known feature ids are not expected in these scripts.
      const guids = (text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) || [])
        .filter((g) => g !== '00000000-0000-0000-0000-000000000000');
      expect(guids).toEqual([]);
      const hosts = (text.match(/([^\s'"/(]+)\.sharepoint\.com/gi) || [])
        .map((h) => h.replace(/\.sharepoint\.com$/i, ''))
        .filter((h) => h.indexOf('$') < 0 && h.indexOf('<') < 0 && !/^(contoso|contoso-admin)$/i.test(h) && !/^\[a-z0-9-\]\+(\\|-admin\\)?$/.test(h));
      expect(hosts).toEqual([]);
    });

    it('records which cmdlets and parameters were verified, with the documentation URL and date', () => {
      expect(text).toContain('CMDLET VERIFICATION (read 2026-12-05 from');
      expect(text).toContain('https://raw.githubusercontent.com/pnp/powershell/dev/documentation/<Cmdlet>.md');
      const tableLines = text.split(/\r?\n/).filter((l) => l.trim().indexOf('| ') === 0);
      expectedWrites.forEach((n) => expect(tableLines.some((l) => l.indexOf(`| ${n} `) >= 0)).toBe(true));
    });

    it('requires PowerShell 7.4', () => {
      expect(text).toContain('#Requires -Version 7.4');
    });
  });
}

describeWriteScript(
  'scripts/RESET-SEED-SITE.ps1',
  resetText,
  ['Remove-PnPFile', 'Remove-PnPListItem', 'Remove-PnPList', 'Remove-PnPNavigationNode', 'Remove-PnPWeb', 'Set-PnPHomePage'],
  /Assert-SeedTarget\b/
);

describeWriteScript(
  'scripts/SCAN-ACCOUNT-ACCESS.ps1',
  accessText,
  ['Set-PnPTenantSite', 'Remove-PnPSiteCollectionAdmin'],
  /Assert-ListedSite\b[\s\S]*Assert-(AdminConnection|SiteConnection)\b/
);

describe('scripts/RESET-SEED-SITE.ps1', () => {
  const writes = findWrites(resetText);
  const code = codeOf(resetText);

  it('requires -ManifestPath and refuses without a version 2 seed manifest for the same site', () => {
    expect(resetText).toMatch(/\[Parameter\(Mandatory = \$true\)\]\s*\n\s*\[ValidateNotNullOrEmpty\(\)\]\s*\n\s*\[string\[\]\]\$ManifestPath/);
    expect(resetText).toContain("throw 'Refused: -ManifestPath is required.");
    expect(resetText).toContain("$SeedManifestSchema = 'classic-to-html-pages/seed-manifest'");
    expect(resetText).toMatch(/is not a version 2 seed manifest/);
    expect(resetText).toMatch(/-ne 'scripts\/SEED-TEST-SITE\.ps1'/);
    expect(resetText).toMatch(/\.TrimEnd\('\/'\)\.Equals\(\$SiteUrl, \[StringComparison\]::OrdinalIgnoreCase\)\) \{\s*\n\s*throw "Refused: \$path is for/);
    expect(resetText).toContain("(Get-Prop $m 'siteCreatedBySeed') -ne $true");
  });

  it('checks the seed marker that SEED-TEST-SITE.ps1 sets, before any write', () => {
    const seedText = fs.readFileSync(path.join(root, 'scripts/SEED-TEST-SITE.ps1'), 'utf8');
    const marker = 'Classic to HTML Pages seed site - safe to delete';
    expect(seedText).toContain(`$SeedMarker = '${marker}'`);
    expect(resetText).toContain(`$SeedMarker = '${marker}'`);
    const markerCheck = code.indexOf('IndexOf($SeedMarker');
    expect(markerCheck).toBeGreaterThan(0);
    const firstWrite = Math.min(...writes.map((w) => w.lineNo));
    const markerLine = toCodeLines(resetText).find((l) => l.code.indexOf('IndexOf($SeedMarker') >= 0);
    expect((markerLine as { lineNo: number }).lineNo).toBeLessThan(firstWrite);
    expect(resetText).toMatch(/throw "Refused: \$SiteUrl does not carry the seed marker/);
  });

  it('asks the user to type the site name unless -WhatIf, before any write', () => {
    expect(resetText).toMatch(/if \(-not \$WhatIfPreference\) \{\s*\n\s*\$typed = Read-Host "Type the seed site name \(\$SiteName\)/);
    expect(resetText).toMatch(/if \(\$typed -cne \$SiteName\) \{\s*\n\s*throw 'Confirmation did not match\. Nothing was changed\.'/);
    const typedLine = toCodeLines(resetText).find((l) => /\$typed = Read-Host/.test(l.code)) as { lineNo: number };
    expect(typedLine.lineNo).toBeLessThan(Math.min(...writes.map((w) => w.lineNo)));
  });

  it('refuses protected site names', () => {
    expect(resetText).toMatch(/\$ProtectedSiteNames\s*=\s*@\('SharePointSearchDirectoryAgent'/);
    expect(resetText).toMatch(/IndexOf\('SharePointSearchDirectoryAgent',\s*\[StringComparison\]::OrdinalIgnoreCase\)/);
  });

  it('uses the recycle bin for files, list items and lists', () => {
    writes.filter((w) => /Remove-PnP(File|ListItem|List)\b/.test(w.raw)).forEach((w) => expect(w.raw).toMatch(/ -Recycle /));
  });

  it('removes subsites only with -IncludeSubsites (default off)', () => {
    expect(resetText).toMatch(/\[switch\]\$IncludeSubsites/);
    const web = writes.find((w) => /Remove-PnPWeb/.test(w.raw)) as IWriteSite;
    const before = resetText.split(/\r?\n/).slice(0, web.lineNo).join('\n');
    const section = before.slice(before.lastIndexOf('# 7. Subsites'));
    expect(section).toMatch(/if \(-not \$IncludeSubsites\) \{[\s\S]*continue/);
  });

  it('checks unique ids before removing seed files and Convert pages, and versions unless -IncludeModified', () => {
    expect(code).toMatch(/if \(\$state\.UniqueId -ne \$expectedId\)/);
    expect(code).toMatch(/if \(\$state\.Version -ne \$expectedVersion -and -not \$IncludeModified\)/);
    expect(resetText).toContain("$RollbackManifestSchema = 'classic-to-html-pages/rollback-manifest'");
    ["'serverRelativeUrl'", "'uniqueId'", "'version'"].forEach((f) => expect(resetText).toContain(`Get-Prop $e ${f}`));
  });

  it('only acts inside the seed site', () => {
    expect(resetText).toMatch(/function Assert-SeedTarget/);
    expect(resetText).toContain('is not inside the seed site');
    expect(resetText).toMatch(/\[ValidatePattern\('\^https:\/\/\[a-z0-9-\]\+\\\.sharepoint\\\.com\/sites\//);
  });

  it('writes a CSV log (also under -WhatIf) and never deletes the site', () => {
    expect(resetText).toMatch(/Export-Csv -LiteralPath \$LogPath -NoTypeInformation -Encoding utf8 -WhatIf:\$false/);
    expect(resetText).toContain('The seed site itself was not deleted.');
  });
});

describe('scripts/SCAN-ACCOUNT-ACCESS.ps1', () => {
  const writes = findWrites(accessText);

  it('requires an explicit site list, account, admin URL and audit log', () => {
    const paramBlock = accessText.slice(accessText.indexOf('param('), accessText.indexOf('[switch]$RespectPriorState'));
    ['SiteListPath', 'Account', 'AdminUrl', 'ClientId', 'AuditLogPath'].forEach((p) => {
      const chunk = paramBlock.split(/\r?\n\s*\r?\n/).find((c) => c.indexOf(`[string]$${p}`) >= 0) || '';
      expect(chunk).toContain('[Parameter(Mandatory = $true)]');
    });
    expect(accessText).toMatch(/\[ValidateSet\('Add', 'Remove'\)\]/);
  });

  it('refuses a missing or empty list, wildcards and URLs on another tenant', () => {
    expect(accessText).toContain('An explicit list of sites is required.');
    expect(accessText).toMatch(/if \(\$sites\.Count -eq 0\) \{\s*\n\s*throw "Refused: the site list \$Path is empty/);
    expect(accessText).toMatch(/if \(\$t\.Contains\('\*'\) -or \$t\.Contains\('\?'\)\) \{\s*\n\s*throw "Refused: wildcards are not allowed/);
    expect(accessText).toMatch(/if \(\$uri\.Host\.ToLowerInvariant\(\) -ne \$TenantHost\) \{\s*\n\s*throw "Refused: '\$t' is not on the tenant of the admin URL/);
    expect(accessText).toMatch(/\$TenantHost = "\$TenantName\.sharepoint\.com"/);
  });

  it('re-checks every site against the list immediately before each write', () => {
    expect(accessText).toMatch(/function Assert-ListedSite/);
    writes.forEach((w) => {
      const lines = accessText.split(/\r?\n/).slice((w.guardLine as number) - 1, w.lineNo - 1).join('\n');
      expect(lines).toContain('Assert-ListedSite -Site $site');
    });
  });

  it('adds through Set-PnPTenantSite -Owners and removes with Remove-PnPSiteCollectionAdmin', () => {
    const add = writes.find((w) => /Set-PnPTenantSite/.test(w.raw)) as IWriteSite;
    expect(add.raw).toMatch(/Set-PnPTenantSite -Identity \$site -Owners \$Account -Connection \$adminConn/);
    const remove = writes.find((w) => /Remove-PnPSiteCollectionAdmin/.test(w.raw)) as IWriteSite;
    expect(remove.raw).toMatch(/Remove-PnPSiteCollectionAdmin -Owners \$Account -Connection \$siteConn/);
  });

  it('reads the current administrators first and skips no-ops', () => {
    expect(accessText).toContain('Get-PnPSiteCollectionAdmin -Connection $conn');
    expect(accessText).toContain("'no-op (already admin)'");
    expect(accessText).toContain("'no-op (not an admin)'");
    const prevLine = toCodeLines(accessText).find((l) => /\$prev = Get-PreviousState/.test(l.code)) as { lineNo: number };
    expect(prevLine.lineNo).toBeLessThan(Math.min(...writes.map((w) => w.lineNo)));
  });

  it('respects the prior state from the audit log and never removes the primary administrator', () => {
    expect(accessText).toMatch(/\[switch\]\$RespectPriorState/);
    expect(accessText).toMatch(/function Get-PriorAddState/);
    expect(accessText).toContain("$_.Action -eq 'Add' -and $_.WhatIf -eq 'no'");
    expect(accessText).toMatch(/if \(\$prior -ne 'not-admin'\) \{/);
    expect(accessText).toContain("'kept (primary site collection administrator)'");
  });

  it('appends an audit CSV row with the agreed columns, also under -WhatIf', () => {
    ['TimestampUtc', 'Action', 'Site', 'Account', 'Result', 'PreviousState', 'Operator', 'WhatIf'].forEach((c) =>
      expect(accessText).toContain(`        ${c} = `)
    );
    expect(accessText).toMatch(/Export-Csv -LiteralPath \$AuditLogPath -Append -NoTypeInformation -Encoding utf8 -WhatIf:\$false/);
    expect(accessText).toContain('Get-PnPWeb -Includes CurrentUser -Connection $adminConn');
    expect(accessText).toContain('$script:Operator = $env:USERNAME');
  });

  it('asks the user to type the number of sites unless -WhatIf', () => {
    expect(accessText).toMatch(/if \(-not \$WhatIfPreference\) \{\s*\n\s*\$typed = Read-Host "Type the number of sites/);
    expect(accessText).toContain('if ($typed -cne "$($siteList.Count)")');
  });

  it('explains why access is needed and that it should be removed afterwards', () => {
    expect(accessText).toContain('scan runs as the signed-in user');
    expect(accessText).toContain('remove it afterwards, and keep the audit CSV');
  });
});
