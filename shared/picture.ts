// A picture for the robot's face: a company logo, a photo. The portal crops it to the round screen in
// the browser and turns it into exactly what the screen takes, 240 x 240 dots of 16 bits, and nothing
// after that changes it: the server keeps those bytes, the robot (firmware/picture.py) sends them to
// its screen and the portal draws the same ones back. So what you see here is what it shows.

export const PICTURE_SIDE = 240
export const PICTURE_BYTES = PICTURE_SIDE * PICTURE_SIDE * 2
/** How many pictures the server keeps. */
export const MAX_PICTURES = 20
export const pictureIdPattern = /^[0-9a-f]{12}$/

export interface PictureInfo {
  id: string
  name: string
  createdAt: string
}

/** The screen's own dots (5 bits red, 6 green, 5 blue, high byte first) from a canvas's red, green, blue, alpha. */
export function toScreen(rgba: Uint8Array | Uint8ClampedArray): Uint8Array {
  const out = new Uint8Array((rgba.length / 4) * 2)
  for (let i = 0, o = 0; i < rgba.length; i += 4, o += 2) {
    const v = ((rgba[i]! & 0xf8) << 8) | ((rgba[i + 1]! & 0xfc) << 3) | (rgba[i + 2]! >> 3)
    out[o] = v >> 8
    out[o + 1] = v & 0xff
  }
  return out
}

/** And back, for drawing it in the portal. */
export function fromScreen(bytes: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray((bytes.length >> 1) * 4)
  for (let i = 0, o = 0; i + 1 < bytes.length; i += 2, o += 4) {
    const v = (bytes[i]! << 8) | bytes[i + 1]!
    const r = v >> 11
    const g = (v >> 5) & 63
    const b = v & 31
    out[o] = (r << 3) | (r >> 2)
    out[o + 1] = (g << 2) | (g >> 4)
    out[o + 2] = (b << 3) | (b >> 2)
    out[o + 3] = 255
  }
  return out
}
