/** Normalize common address-form labels to the canonical state names used by shipping rates. */
export function normalizeShippingState(country: string, state: string): string {
  const normalized = state.trim().replace(/\\s+/g, ' ');
  const normalizedCountry = country.trim().replace(/\\s+/g, ' ').toLowerCase();
  if (normalizedCountry !== 'nigeria' && normalizedCountry !== 'ng') return normalized;
  return normalized.replace(/\\s+state$/i, '').trim();
}
