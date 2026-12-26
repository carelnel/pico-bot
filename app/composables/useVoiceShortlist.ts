import type { ShortlistVoice } from '~~/shared/settings'

const MOST = 40

/** The starred voices and the ones kept with their effects. One list for the house, saved as soon as it changes. */
export function useVoiceShortlist() {
  const { settings, save } = useSettings()
  const list = computed<ShortlistVoice[]>(() => settings.value?.voices.shortlist ?? [])
  const store = async (shortlist: ShortlistVoice[]) => Boolean(await save('voices', { shortlist }, true))
  const plain = (voice: string, speaker = 0) => list.value.find((v) => v.voice === voice && v.speaker === speaker && !v.effects)
  const starred = (voice: string, speaker = 0) => Boolean(plain(voice, speaker))

  async function add(entry: Omit<ShortlistVoice, 'id'>) {
    if (list.value.length >= MOST) {
      useToast().show(`The shortlist is full (${MOST}). Take one off first.`)
      return false
    }
    return store([...list.value, { ...entry, name: entry.name.trim().slice(0, 60), id: Math.random().toString(36).slice(2, 10) }])
  }
  /** The star next to a voice: on the shortlist, or off it again. */
  async function star(voice: string, speaker: number, name: string) {
    const there = plain(voice, speaker)
    return there ? remove(there.id) : add({ name, voice, speaker, effects: null, speed: null })
  }
  const remove = (id: string) => store(list.value.filter((v) => v.id !== id))
  const rename = (id: string, name: string) => store(list.value.map((v) => (v.id === id ? { ...v, name: name.trim().slice(0, 60) || v.name } : v)))
  return { list, starred, star, add, remove, rename }
}
