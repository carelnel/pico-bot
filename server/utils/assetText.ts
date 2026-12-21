// Files bundled with `nitro.serverAssets` come back from useStorage() as a string in `nuxt dev`, but in
// the built server Nitro keeps any type it doesn't know as text (.py, for one) as bytes. String(bytes)
// would give "35,32,82,..." instead of the file, so decode them.
export function assetText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  if (value instanceof Uint8Array) return new TextDecoder().decode(value)
  if (value instanceof ArrayBuffer) return new TextDecoder().decode(new Uint8Array(value))
  // Some storage drivers hand back a serialised Buffer: { type: 'Buffer', data: [...] }.
  if (typeof value === 'object' && (value as { type?: unknown }).type === 'Buffer' && Array.isArray((value as { data?: unknown }).data)) {
    return new TextDecoder().decode(Uint8Array.from((value as { data: number[] }).data))
  }
  return String(value)
}
