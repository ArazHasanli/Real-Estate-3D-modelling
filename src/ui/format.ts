/**
 * Azerbaijani number format (1.234.567,5). Done by hand because some browsers ship without
 * 'az' locale data and silently fall back to English (78.4 instead of 78,4).
 */
const base = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export function formatNumber(n: number, maxDecimals = 1): string {
  const rounded = Math.round(n * 10 ** maxDecimals) / 10 ** maxDecimals;
  return base.format(rounded).replace(/[,.]/g, (c) => (c === ',' ? '.' : ','));
}
