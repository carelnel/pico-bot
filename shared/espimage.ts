// A MicroPython file for an ESP32-S3: is it the right one? Asked by the server when it fetches one,
// and by the page when a person chooses one.

/** Looks at the first bytes of a file: is it MicroPython for an ESP32-S3, whole, made to start at 0? Says what is wrong, or null. */
export function imageTrouble(image: Uint8Array): string | null {
  const at = (n: number) => image[n] ?? -1
  if (image.length < 0x20000 || at(0) !== 0xe9) return 'That is not a MicroPython file for this board. It is the one ending in .bin (not .app-bin or .uf2).'
  // Two bytes for the kind of chip: 9 is the ESP32-S3.
  if (at(12) !== 9 || at(13) !== 0) return 'That file is for another chip, not the ESP32-S3.'
  // The list of what is where, and the program itself behind it.
  if (at(0x8000) !== 0xaa || at(0x8001) !== 0x50 || at(0x10000) !== 0xe9) return 'That file is only a part of MicroPython. Take the one ending in .bin, not .app-bin.'
  return null
}

/** Whether the build in a file can use the big (octal) memory these boards have. */
export function hasBigMemory(image: Uint8Array): boolean {
  const word = new TextEncoder().encode('Octal-SPIRAM')
  outer: for (let i = image.indexOf(word[0]!); i >= 0; i = image.indexOf(word[0]!, i + 1)) {
    for (let k = 1; k < word.length; k++) if (image[i + k] !== word[k]) continue outer
    return true
  }
  return false
}
