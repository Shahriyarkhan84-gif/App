const NAMES: Record<string, string> = {
  PK: 'Pakistan', IN: 'India', BD: 'Bangladesh', NP: 'Nepal', LK: 'Sri Lanka', AF: 'Afghanistan', AE: 'United Arab Emirates',
  SA: 'Saudi Arabia', QA: 'Qatar', OM: 'Oman', KW: 'Kuwait', BH: 'Bahrain', GB: 'United Kingdom', US: 'United States', CA: 'Canada',
  AU: 'Australia', DE: 'Germany', FR: 'France', IT: 'Italy', ES: 'Spain', TR: 'Türkiye', MY: 'Malaysia', SG: 'Singapore', CN: 'China',
};

/** Country name for an ISO code, falling back to the code. */
export function countryName(code: string) {
  const c = code.toUpperCase();
  if (NAMES[c]) return NAMES[c];
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) ?? c;
  } catch {
    return c;
  }
}
