import type { ICustomScriptState } from '../../contracts';

/**
 * SharePoint PermissionKind values used for the custom script heuristic (FINDINGS F-04).
 * Permission kind k is bit (k - 1) of the 64-bit effective permission mask, which REST
 * returns split into High (bits 32-63) and Low (bits 0-31).
 */
export const PERMISSION_KIND = {
  addAndCustomizePages: 30,
  manageWeb: 31
} as const;

/** True when the mask (High, Low) contains permission kind k. */
export function hasPermissionKind(high: number, low: number, kind: number): boolean {
  const bit = kind - 1;
  if (bit < 0 || bit > 63) return false;
  if (bit < 32) return ((low >>> bit) & 1) === 1;
  return ((high >>> (bit - 32)) & 1) === 1;
}

/** Build the (High, Low) mask for a set of permission kinds (used by fakes and mocks). */
export function permissionMaskFor(kinds: number[]): { high: number; low: number } {
  let high = 0;
  let low = 0;
  kinds.forEach((k) => {
    const bit = k - 1;
    if (bit < 0 || bit > 63) return;
    if (bit < 32) low = (low | (1 << bit)) >>> 0;
    else high = (high | (1 << (bit - 32))) >>> 0;
  });
  return { high, low };
}

/**
 * Heuristic used by PnP (IsNoScriptSite): on a NoScript site even owners lack
 * AddAndCustomizePages. Authoritative only for accounts that can manage the web.
 */
export function customScriptStateFromPermissions(
  manageWeb: boolean,
  addAndCustomizePages: boolean
): ICustomScriptState {
  if (!manageWeb) {
    return {
      state: 'unknown',
      source: 'effective-permissions',
      detail:
        'The signed-in account cannot manage this site, so whether custom script is allowed cannot be inferred from its permissions.'
    };
  }
  if (addAndCustomizePages) {
    return {
      state: 'allowed',
      source: 'effective-permissions',
      detail:
        'The account can manage this site and has the Add and Customize Pages permission, so custom script appears to be allowed.'
    };
  }
  return {
    state: 'blocked',
    source: 'effective-permissions',
    detail:
      'The account can manage this site but lacks the Add and Customize Pages permission, which indicates custom script is blocked (NoScript).'
  };
}
