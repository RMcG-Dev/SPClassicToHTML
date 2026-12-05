/**
 * Shared static-analysis helpers for the PowerShell scripts (no PowerShell in the build environment).
 * They strip comments and string contents, track braces and find write cmdlets with their innermost
 * `if ($PSCmdlet.ShouldProcess(...)) { }` guard.
 */
export const WRITE_CMDLET = /\b(?:(?:New|Add|Set|Enable|Disable|Remove|Install|Uninstall|Publish|Invoke|Submit|Copy|Move|Rename|Clear|Grant|Revoke|Approve|Deny|Register)-PnP\w+|Register-\w+)/;

export interface ICodeLine {
  lineNo: number;
  raw: string;
  code: string;
}

/** Removes block comments, line comments and the contents of quoted strings, line by line. */
export function toCodeLines(text: string): ICodeLine[] {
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

export interface IWriteSite {
  lineNo: number;
  raw: string;
  guardLine: number | undefined;
}

/** Walks the code tracking braces and returns every write cmdlet with its innermost ShouldProcess guard. */
export function findWrites(text: string): IWriteSite[] {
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
