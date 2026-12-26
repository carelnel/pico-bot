/** A Wi-Fi signal in words. */
export function signalWords(rssi?: number | null): { label: string; state: 'good' | 'warn' | 'bad' } {
  if (rssi === null || rssi === undefined) return { label: 'unknown', state: 'warn' }
  if (rssi >= -60) return { label: 'strong', state: 'good' }
  if (rssi >= -72) return { label: 'good', state: 'good' }
  if (rssi >= -82) return { label: 'fair', state: 'warn' }
  return { label: 'weak', state: 'bad' }
}
