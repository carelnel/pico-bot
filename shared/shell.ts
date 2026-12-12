// Body colours for the robot in the portal's pictures, to match the filament it was printed in.
// Only the preview uses these; the real robot is whatever colour you print it.

export interface Shell {
  key: string
  label: string
  /** Top and bottom of the body's gradient, its outline, and the darker neck, feet and arm joints. */
  hi: string
  lo: string
  edge: string
  joint: string
}

export const shells: Shell[] = [
  { key: 'stone', label: 'Stone grey', hi: '#b4b2bc', lo: '#9d9ba6', edge: '#6e6c78', joint: '#74727c' },
  { key: 'white', label: 'Matte white', hi: '#f4f3f1', lo: '#dcdad6', edge: '#b9b6b0', joint: '#55565c' },
  { key: 'charcoal', label: 'Charcoal', hi: '#4a4b52', lo: '#35363c', edge: '#232428', joint: '#1c1d21' },
  { key: 'sky', label: 'Sky blue', hi: '#a9d4f5', lo: '#86bde9', edge: '#5d93c2', joint: '#4b6f91' },
  { key: 'mint', label: 'Mint', hi: '#b5ecd4', lo: '#8fd9ba', edge: '#5fae8d', joint: '#4b7d68' },
  { key: 'peach', label: 'Peach', hi: '#ffd2b8', lo: '#f6b592', edge: '#d18966', joint: '#8a5a45' },
  { key: 'lilac', label: 'Lilac', hi: '#d9c8f5', lo: '#bea6ea', edge: '#8f77c0', joint: '#5f4d85' },
  { key: 'sunny', label: 'Sunny yellow', hi: '#ffe48a', lo: '#f7cf55', edge: '#c9a133', joint: '#6f5a22' },
]

export const shellKeys = shells.map((s) => s.key) as [string, ...string[]]

export function shellColor(key: string | null | undefined): Shell {
  return shells.find((s) => s.key === key) ?? shells[0]!
}
