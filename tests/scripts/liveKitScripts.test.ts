/**
 * Static checks on the Round 2 live kit scripts: scripts/RESET-SEED-SITE.ps1 and
 * scripts/SCAN-ACCOUNT-ACCESS.ps1. PowerShell may not be available in the build environment, so these
 * tests read the script text (see psStatic.ts) and check the safety structure: SupportsShouldProcess,
 * every write cmdlet inside an `if ($PSCmdlet.ShouldProcess(...)) { }` block with a target assertion
 * before it and an explicit -Connection, the refusals, typed confirmations and logs. The one
 * exception is ConvertTo-UtcSecond, a pure helper, which is also run through pwsh when it is on PATH
 * (the test is skipped with a message otherwise); no tenant is ever contacted.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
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
    expect(code).toMatch(/elseif \(\$state\.Version -ne \$expectedVersion\)/);
    expect(code).toMatch(/if \(\$isModified -and -not \$IncludeModified\)/);
    expect(resetText).toContain("$RollbackManifestSchema = 'classic-to-html-pages/rollback-manifest'");
    ["'serverRelativeUrl'", "'uniqueId'", "'version'", "'modifiedAt'"].forEach((f) => expect(resetText).toContain(`Get-Prop $e ${f}`));
  });

  describe('Convert pages: modified-time check (L-17a: a draft save changed Modified but not the 1.0 version)', () => {
    const lines = resetText.split(/\r?\n/);
    const fnBody = (name: string): string => {
      const start = lines.findIndex((l) => l.indexOf(`function ${name} {`) === 0);
      const end = lines.findIndex((l, i) => i > start && l === '}');
      return start < 0 || end < 0 ? '' : lines.slice(start, end + 1).join('\n');
    };
    const sectionStart = resetText.indexOf('# 4. Pages created by the Convert module');
    const section4 = resetText.slice(sectionStart, resetText.indexOf('# 5. List items'));
    const section4Code = codeOf(section4);

    it('finds the helpers and section 4 (sanity check for the parser)', () => {
      expect(sectionStart).toBeGreaterThan(0);
      expect(fnBody('Get-FileState')).not.toBe('');
      expect(fnBody('ConvertTo-UtcSecond')).not.toBe('');
    });

    it("Get-FileState returns the file's TimeLastModified (what the manifest stores), not the item's Modified", () => {
      const body = fnBody('Get-FileState');
      const bodyCode = codeOf(body);
      // UniqueId and version still come from the list item.
      expect(body).toMatch(/\$item = Get-PnPFile -Url \$ServerRelativeUrl -AsListItem -ThrowExceptionIfFileNotFound -Connection \$Connection -ErrorAction Stop/);
      expect(body).toContain("UniqueId = ConvertTo-NormalGuid \"$($item.FieldValues['UniqueId'])\"");
      expect(body).toContain("Version = \"$($item.FieldValues['_UIVersionString'])\"");
      // The modified time comes from the File object (Get-PnPFile without -AsListItem).
      // Live (L-17a re-run): -ThrowExceptionIfFileNotFound without -AsListItem made this call fail every time,
      // so the File read must not use it, and must load TimeLastModified explicitly.
      expect(bodyCode).toMatch(/\$file = Get-PnPFile -Url \$ServerRelativeUrl -Connection \$Connection -ErrorAction Stop\s*\n/);
      expect(bodyCode).not.toMatch(/\$file = Get-PnPFile[^\n]*-ThrowExceptionIfFileNotFound/);
      expect(bodyCode).toMatch(/Get-PnPProperty -ClientObject \$file -Property TimeLastModified -Connection \$Connection/);
      expect(bodyCode).toMatch(/\$modified = ConvertTo-UtcSecond \$file\.TimeLastModified/);
      expect(bodyCode).toMatch(/Modified = \$modified/);
      expect(body).not.toMatch(/FieldValues\['Modified'\]/);
      // A failure to read it leaves $null (listed as manual by section 4), never a made-up value.
      expect(bodyCode).toMatch(/\$modified = \$null\s*\n\s*try \{/);
      expect(bodyCode).toMatch(/catch \{\s*\n\s*if \(Test-SafetyStop \$_\) \{ throw \}\s*\n\s*\$modified = \$null\s*\n\s*\}/);
    });

    describe('ConvertTo-UtcSecond run through PowerShell (de-DE and ar-SA cultures)', () => {
      const probe = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', '$PSVersionTable.PSVersion.Major'], { encoding: 'utf8' });
      const hasPwsh = !probe.error && probe.status === 0;
      const runIt = hasPwsh ? it : it.skip;
      if (!hasPwsh) {
        console.warn('Skipped: pwsh (PowerShell 7) is not on PATH, so ConvertTo-UtcSecond was only checked statically.');
      }
      const cases: Array<[string, string, string | null]> = [
        ['DateTime Kind Utc', '[datetime]::new(2026, 12, 7, 22, 54, 54, [DateTimeKind]::Utc)', '2026-12-07T22:54:54Z'],
        ['DateTime Kind Local', '[datetime]::new(2026, 12, 7, 22, 54, 54, [DateTimeKind]::Utc).ToLocalTime()', '2026-12-07T22:54:54Z'],
        ['DateTime Kind Unspecified (taken as UTC)', '[datetime]::new(2026, 12, 7, 22, 54, 54, [DateTimeKind]::Unspecified)', '2026-12-07T22:54:54Z'],
        ['DateTimeOffset +10:00', '[DateTimeOffset]::new(2026, 12, 8, 8, 54, 54, [TimeSpan]::FromHours(10))', '2026-12-07T22:54:54Z'],
        ['ISO string with Z', "'2026-12-07T22:54:54Z'", '2026-12-07T22:54:54Z'],
        ['ISO string with milliseconds', "'2026-12-07T22:54:54.789Z'", '2026-12-07T22:54:54Z'],
        ['ISO string with offset', "'2026-12-08T08:54:54+10:00'", '2026-12-07T22:54:54Z'],
        ['ConvertFrom-Json value', "('{\"m\":\"2026-12-07T22:58:00Z\"}' | ConvertFrom-Json).m", '2026-12-07T22:58:00Z'],
        ['garbage string', "'not a date'", null],
        ['empty string', "''", null],
        ['null', '$null', null]
      ];

      runIt.each(['de-DE', 'ar-SA'])('formats every sample correctly under %s', (culture) => {
        const lines2 = [
          "$ErrorActionPreference = 'Stop'",
          'Set-StrictMode -Version 3.0',
          fnBody('ConvertTo-UtcSecond'),
          `[System.Threading.Thread]::CurrentThread.CurrentCulture = [System.Globalization.CultureInfo]::GetCultureInfo('${culture}')`,
          `[System.Globalization.CultureInfo]::CurrentCulture = [System.Globalization.CultureInfo]::GetCultureInfo('${culture}')`,
          '$out = [ordered]@{}',
          ...cases.map(([name, expr]) => `$out['${name}'] = ConvertTo-UtcSecond (${expr})`),
          '$out | ConvertTo-Json -Compress'
        ];
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'utcsecond-'));
        const file = path.join(dir, 'probe.ps1');
        fs.writeFileSync(file, lines2.join('\n'), 'utf8');
        try {
          const res = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', file], { encoding: 'utf8' });
          expect(res.stderr).toBe('');
          expect(res.status).toBe(0);
          const got = JSON.parse(res.stdout.trim()) as Record<string, string | null>;
          cases.forEach(([name, , want]) => expect({ name, value: got[name] }).toEqual({ name, value: want }));
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }, 60000);
    });

    it('formats times with ToUniversalTime, InvariantCulture and yyyy-MM-ddTHH:mm:ssZ', () => {
      const body = fnBody('ConvertTo-UtcSecond');
      expect(body).toContain("$fmt = 'yyyy-MM-ddTHH:mm:ssZ'");
      expect(body).toContain('$inv = [System.Globalization.CultureInfo]::InvariantCulture');
      expect(body).toMatch(/\.ToUniversalTime\(\)\.ToString\(\$fmt, \$inv\)/);
      // A DateTime of Kind Unspecified would otherwise be taken as local time by ToUniversalTime.
      expect(body).toMatch(/\[DateTimeKind\]::Unspecified\) \{ \$dt = \[datetime\]::SpecifyKind\(\$dt, \[DateTimeKind\]::Utc\)/);
      // Strings (manifest values) are parsed with the invariant culture, never the current one.
      expect(body).toMatch(/\[DateTimeOffset\]::TryParse\(\$text, \$inv, \$styles, \[ref\]\$parsed\)/);
      // Every ToString call in the helper passes the invariant culture.
      const calls = body.match(/\.ToString\([^)]*\)/g) || [];
      expect(calls.length).toBeGreaterThanOrEqual(3);
      calls.forEach((call) => expect(call).toContain('$inv'));
      // Unreadable values come back as $null (the caller then lists the page as manual).
      expect(body).toMatch(/return \$null\s*\n\}$/);
    });

    it('reads the manifest modifiedAt as a raw value (not culture-formatted by string interpolation)', () => {
      expect(section4).toContain("$expectedModified = ConvertTo-UtcSecond (Get-Prop $e 'modifiedAt')");
      expect(section4).not.toMatch(/"\$\(Get-Prop \$e 'modifiedAt'\)"/);
    });

    it('treats a changed version OR a changed modified time as modified', () => {
      expect(section4Code).toMatch(/elseif \(\$state\.Version -ne \$expectedVersion\) \{\s*\n\s*\$changes\.Add\(/);
      expect(section4Code).toMatch(/elseif \(\$state\.Modified -ne \$expectedModified\) \{\s*\n\s*\$changes\.Add\(/);
      expect(section4).toContain('modified time changed (now $($state.Modified), manifest $expectedModified)');
      expect(section4).toContain('version changed (now $($state.Version), manifest $expectedVersion)');
      expect(section4Code).toMatch(/\$isModified = \$changes\.Count -gt 0/);
      // The old version-only check must not come back.
      expect(section4Code).not.toMatch(/if \(\$state\.Version -ne \$expectedVersion -and -not \$IncludeModified\)/);
    });

    it('treats an unreadable version or modified time (current or manifest) as modified', () => {
      expect(section4Code).toMatch(
        /if \(\[string\]::IsNullOrWhiteSpace\(\$state\.Version\) -or \[string\]::IsNullOrWhiteSpace\(\$expectedVersion\)\) \{\s*\n\s*\$changes\.Add\(/
      );
      expect(section4Code).toMatch(/if \(\$null -eq \$state\.Modified -or \$null -eq \$expectedModified\) \{\s*\n\s*\$changes\.Add\(/);
      expect(section4).toContain('modified time cannot be read');
      expect(section4).toContain('version cannot be read');
    });

    it("logs a modified page as 'manual' with the reasons and skips it, unless -IncludeModified", () => {
      const sec4Lines = section4.split(/\r?\n/);
      const i = sec4Lines.findIndex((l) => /-Action 'manual'/.test(l) && /Modified since the run/.test(l));
      expect(i).toBeGreaterThan(0);
      expect(sec4Lines[i]).toContain("$($changes -join '; ')");
      expect(sec4Lines[i - 1]).toMatch(/^\s*if \(\$isModified -and -not \$IncludeModified\) \{$/);
      expect(sec4Lines[i + 1]).toMatch(/^\s*continue$/);
    });

    it('runs every check before the recycle guard, and keeps the site and UniqueId guards', () => {
      const pos = (needle: string): number => section4Code.indexOf(needle);
      const guard = pos('if ($PSCmdlet.ShouldProcess($url');
      expect(guard).toBeGreaterThan(0);
      [
        'Test-UrlUnder -Url $srv -Root $SiteServerRelativeUrl',
        'if ([string]::IsNullOrEmpty($expectedId))',
        'if ($null -eq $state)',
        'if ($state.UniqueId -ne $expectedId)',
        'if ($isModified -and -not $IncludeModified)'
      ].forEach((n) => {
        expect(pos(n)).toBeGreaterThanOrEqual(0);
        expect(pos(n)).toBeLessThan(guard);
      });
      expect(section4Code.slice(guard)).toMatch(/Assert-SeedTarget -Connection \$conn -ServerRelativeUrl \$srv\s*\n\s*try \{\s*\n\s*Remove-PnPFile -ServerRelativeUrl \$srv -Recycle/);
    });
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
