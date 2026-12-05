/* eslint-disable no-script-url -- hostile javascript: URLs are test inputs, never executed. */
/** Sample and hostile template parameters for WS-M tests. Fictional content; contoso.sharepoint.com only. */
import type { ITemplateParameters } from '../../src/contracts/toolkit';

export const TENANT_HOSTS = ['contoso.sharepoint.com'];

export const SAMPLE_PARAMS: ITemplateParameters = {
  title: 'Team news & updates',
  subtitle: 'What the facilities team is working on this quarter',
  logoUrl: '/sites/intranet/SiteAssets/logo.png',
  logoAlt: 'Facilities team logo',
  lang: 'en-GB',
  sections: [
    {
      heading: 'Office moves',
      body: 'The third floor moves in March.\n\nDesks are booked through the usual tool.'
    },
    { heading: 'Accessibility', body: 'Ramps are being added at the north entrance.\nWork starts in April.' }
  ],
  cards: [
    {
      title: 'Book a desk',
      text: 'Reserve a desk for the day.',
      linkUrl: '/sites/intranet/SitePages/Desks.aspx'
    },
    {
      title: 'Report an issue',
      text: 'Tell us about a fault.',
      linkUrl: 'https://contoso.sharepoint.com/sites/facilities'
    },
    { title: 'Opening hours', text: 'Weekdays 7:00 to 19:00.' }
  ],
  kpis: [
    { label: 'Tickets closed', value: '1,234', note: 'Last 90 days' },
    { label: 'Satisfaction', value: '92%' },
    { label: 'Average response', value: '3.5 hours' },
    { label: 'Status', value: 'On track' }
  ]
};

/** XSS and injection payloads used in every field. */
export const XSS_PAYLOADS = [
  '<img src=x onerror=alert(1)>',
  '"><script>alert(1)</script>',
  "'><svg onload=alert(1)>",
  'javascript:alert(1)',
  '</style><script>alert(1)</script>',
  'red;}</style><script>alert(1)</script>',
  '</title><iframe src=//evil.example>',
  '<a href="javascript:alert(1)">x</a>',
  "=cmd|' /C calc'!A0",
  '{{constructor.constructor("alert(1)")()}}',
  '‮evil\u0000'
];

export function hostileParams(payload: string): ITemplateParameters {
  return {
    title: payload,
    subtitle: payload,
    logoUrl: payload,
    logoAlt: payload,
    lang: payload,
    sections: [{ heading: payload, body: payload + '\n\n' + payload }],
    cards: [{ title: payload, text: payload, linkUrl: payload }],
    kpis: [{ label: payload, value: payload, note: payload }]
  };
}
