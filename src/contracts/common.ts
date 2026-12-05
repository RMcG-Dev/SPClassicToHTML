/**
 * Shared primitive types for the Classic to HTML Pages contracts (contracts-v1).
 * After the contracts-v1 tag only the main agent changes files in src/contracts.
 * These types are framework-agnostic: no React, SPFx or DOM-library imports.
 */

/** Bump when a breaking change is made to any canonical JSON shape. */
export const CONTRACTS_VERSION = '2.0.0';

/** ISO 8601 date-time string, for example 2026-12-04T23:12:26Z. */
export type IsoDateTime = string;

/** Absolute URL string (https://...). */
export type AbsoluteUrl = string;

/** Server-relative URL string (/sites/x/SitePages/a.aspx). */
export type ServerRelativeUrl = string;

/** Stable identifier for a finding, derived deterministically from its location (see makeFindingId). */
export type FindingId = string;

export type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical';

/** Classic user-created page types in scope of the retirement (FINDINGS F-01). */
export type ClassicPageType =
  | 'WikiPage'
  | 'WebPartPage'
  | 'PublishingPage'
  | 'BlogPage'
  | 'AspxPage'
  | 'DelveBlogPage';

/** How a script-bearing customisation behaves, which drives its disposition. */
export type ScriptProfileKind =
  | 'static-presentational'
  | 'sharepoint-data'
  | 'external-service'
  | 'third-party-library'
  | 'unknown';

/** Where a referenced resource lives, relative to the HTML page sandbox rules (FINDINGS F-02). */
export type OriginClass =
  | 'same-tenant'
  | 'microsoft-cdn-supported'
  | 'allow-list-required'
  | 'blocked-other';

/** Work-list disposition for an item (the key commercial output). */
export type Disposition =
  | 'AutoConvert'
  | 'AssistedConvert'
  | 'RebuildSPFx'
  | 'HtmlPageCandidate'
  | 'Retire'
  | 'ManualReview';

export type RiskRating = 'low' | 'medium' | 'high';

/** Plain-language reason attached to every classification, rule hit and risk. */
export interface IReason {
  /** Stable rule identifier, for example CLS-SCRIPT-STATIC or HTML-DEP-FETCH. */
  ruleId: string;
  /** Plain-language explanation suitable for a customer-facing report. */
  text: string;
}

/** Person reference. Personal data (A10): keep reports in-tenant. */
export interface IPersonRef {
  displayName?: string;
  /** Login or email, when the API returns one. */
  login?: string;
}
