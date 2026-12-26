// The robots' pictures in the browser (shared/picture.ts): the list, and each one's dots, fetched
// once. A picture's id is made from its contents, so what is known never goes out of date.
import type { PictureInfo } from '~~/shared/picture'
import { PICTURE_BYTES } from '~~/shared/picture'

const known = new Map<string, Promise<Uint8Array | null>>()

export function pictureDots(id: string): Promise<Uint8Array | null> {
  const there = known.get(id)
  if (there) return there
  const asked = fetch(`/api/pictures/${id}`)
    .then(async (r) => {
      const bytes = r.ok ? new Uint8Array(await r.arrayBuffer()) : null
      return bytes?.length === PICTURE_BYTES ? bytes : null
    })
    .catch(() => null)
  known.set(id, asked)
  // Not reached: asked again the next time it is needed.
  void asked.then((bytes) => bytes ?? known.delete(id))
  return asked
}

const list = ref<PictureInfo[] | null>(null)
export function usePictures() {
  async function refresh() {
    list.value = (await api<PictureInfo[]>('/api/pictures')) ?? list.value
  }
  // (Not on a guest's Remote: which pictures there are is the owner's business.)
  if (!list.value && import.meta.client && !useIsGuest().value) void refresh()
  return { pictures: list, refresh }
}
