/**
 * Round 2 host contract between the web part and the Dashboard (types only, no write code).
 * The web part implements it in src/webparts/classicToHtmlPages/round2Host.tsx; every write module is
 * loaded through src/ui/lazyWrite.ts inside that implementation, only when Convert mode is on.
 */
import type * as React from 'react';
import type { IAssessmentResult } from '../contracts';
import type { IConvertModeState } from './settings-convert';

export interface IToolkitUploadSlotContext {
  file: { fileName: string; html: string } | undefined;
  webUrl: string;
}

export interface IRound2Host {
  /** This tenant's SharePoint hosts (allow-list validation). */
  tenantHosts: string[];
  /** The site collection the administrator types to switch Convert mode on. */
  siteCollectionUrl: string;
  currentSiteUrl: string;
  /** Lazily loads the HTML Toolkit tab (not write code). */
  loadToolkit(getAssessment: () => IAssessmentResult | undefined): Promise<{
    render: (uploadSlot?: (ctx: IToolkitUploadSlotContext) => React.ReactNode) => React.ReactElement;
  }>;
  /** Lazily loads the Convert tab and its services; refuses (rejects) unless Convert mode is on. */
  loadConvert(state: IConvertModeState, getAssessment: () => IAssessmentResult | undefined): Promise<{
    render: () => React.ReactElement;
  }>;
  /** Lazily loads the toolkit upload section; refuses (rejects) unless Convert mode is on. */
  loadToolkitPublish(state: IConvertModeState): Promise<{
    renderUpload: (ctx: IToolkitUploadSlotContext) => React.ReactNode;
  }>;
}
