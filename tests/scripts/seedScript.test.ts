/**
 * Static checks on scripts/SEED-TEST-SITE.ps1, scripts/CHECK-PREREQS.ps1 and LIVE-RUN-COMMANDS.txt.
 * PowerShell is not available in the build environment, so these tests read the script text and check
 * its safety structure: every write cmdlet sits inside an `if ($PSCmdlet.ShouldProcess(...)) { }` block,
 * is preceded by a target assertion in that block, and passes an explicit -Connection.
 */
import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '../..');
const seedPath = path.join(root, 'scripts/SEED-TEST-SITE.ps1');
const prereqPath = path.join(root, 'scripts/CHECK-PREREQS.ps1');
const liveRunPath = path.join(root, 'LIVE-RUN-COMMANDS.txt');
const seedContentDir = path.join(root, 'scripts/seed-content');

const seedText = fs.readFileSync(seedPath, 'utf8');
const prereqText = fs.readFileSync(prereqPath, 'utf8');
const liveRunText = fs.readFileSync(liveRunPath, 'utf8');

const WRITE_CMDLET = /\b(?:(?:New|Add|Set|Enable|Disable|Remove|Install|Uninstall|Publish|Invoke|Submit|Copy|Move|Rename|Clear|Grant|Revoke|Approve|Deny|Register)-PnP\w+|Register-\w+)/;

interface ICodeLine {
  lineNo: number;
  raw: string;
  code: string;
}

/** Removes block comments, line comments and the contents of quoted strings, line by line. */
function toCodeLines(text: string): ICodeLine[] {
  const lines = text.split(/\r?\n/);
  const out: ICodeLine[] = [];
  let inBlockComment = false;
  lines.forEach((raw, i) => {
    let line = raw;
    if (inBlockComment) {
      const end = line.indexOf('#>');
      if (end < 0) {
        out.push({ lineNo: i + 1, raw, code: '' });
        return;
      }
      line = line.slice(end + 2);
      inBlockComment = false;
    }
    const start = line.indexOf('<#');
    if (start >= 0) {
      const end = line.indexOf('#>', start + 2);
      if (end < 0) {
        inBlockComment = true;
        line = line.slice(0, start);
      } else {
        line = line.slice(0, start) + line.slice(end + 2);
      }
    }
    // Strip string contents (leftmost match first), then line comments.
    let code = line.replace(/"(?:[^"`]|`.)*"|'[^']*'/g, '""');
    const hash = code.indexOf('#');
    if (hash >= 0) {
      code = code.slice(0, hash);
    }
    out.push({ lineNo: i + 1, raw, code });
  });
  return out;
}

interface IBlock {
  openerLine: number;
  isShouldProcess: boolean;
}

interface IWriteSite {
  lineNo: number;
  raw: string;
  guardLine: number | undefined;
}

/** Walks the code tracking braces and returns every write cmdlet with its innermost ShouldProcess guard. */
function findWrites(text: string): IWriteSite[] {
  const lines = toCodeLines(text);
  const stack: IBlock[] = [];
  const writes: IWriteSite[] = [];
  lines.forEach((l) => {
    const isGuard = /if\s*\(\s*\$PSCmdlet\.ShouldProcess\(/.test(l.raw);
    if (WRITE_CMDLET.test(l.code)) {
      let guard: number | undefined;
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].isShouldProcess) {
          guard = stack[i].openerLine;
          break;
        }
      }
      writes.push({ lineNo: l.lineNo, raw: l.raw, guardLine: guard });
    }
    for (let c = 0; c < l.code.length; c++) {
      const ch = l.code.charAt(c);
      if (ch === '{') {
        stack.push({ openerLine: l.lineNo, isShouldProcess: isGuard });
      } else if (ch === '}') {
        stack.pop();
      }
    }
  });
  if (stack.length !== 0) {
    throw new Error('Unbalanced braces in script; the static check cannot be trusted.');
  }
  return writes;
}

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

  it('records which cmdlets were verified', () => {
    expect(seedText).toContain('CMDLET VERIFICATION');
    expect(seedText).toContain('https://raw.githubusercontent.com/pnp/powershell/dev/documentation/');
  });
});

describe('no hard-coded tenant host', () => {
  const allowed = (token: string): boolean =>
    token.indexOf('$') >= 0 || token.indexOf('<') >= 0 || token.indexOf('{{') >= 0 || /^(contoso|contoso-admin)$/i.test(token);

  const files: string[] = [seedPath, prereqPath, liveRunPath].concat(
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

  it('includes the seed expectations table S1-S9', () => {
    ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9'].forEach((s) => expect(liveRunText).toContain(`| ${s} |`));
  });
});
