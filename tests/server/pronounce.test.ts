// The words the robot says differently: what reaches the speech service, and what stays as it was.
import { freshData, secretOf } from './setup'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { spokenWordsSchema, tidyWords } from '../../shared/pronounce'
import type { SpokenWord } from '../../shared/pronounce'
import { announce, pair } from '../../server/utils/robots'
import { settingsFor, updateSection } from '../../server/utils/settings'
import { pcmToWav, speechForRobot, synthesize } from '../../server/utils/speech'

const asked: { text: string; words: SpokenWord[] }[] = []
vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
  asked.push(JSON.parse(String(init?.body)))
  return new Response(new Uint8Array(pcmToWav(Buffer.alloc(320), 16000)), { status: 200 })
}))

const siobhan: SpokenWord = { word: 'Siobhan', say: 'Shivawn', read: 'voice' }
beforeEach(() => {
  freshData()
  asked.length = 0
})

describe('names and words', () => {
  it('go along with everything that is spoken, and the text keeps its real spelling', async () => {
    updateSection('voice', { words: [siobhan] })
    await speechForRobot('Hi Siobhan.', { voice: 'nl_NL-mls-medium', speaker: 0, speed: 1, effects: null })
    expect(asked).toMatchObject([{ text: 'Hi Siobhan.', words: [siobhan] }])
  })

  it('can be tried before they are saved', async () => {
    updateSection('voice', { words: [siobhan] })
    await synthesize('Hi.', { words: [] })
    expect(asked[0]!.words).toEqual([])
  })

  it('are the same for every robot, also when saved from one robot\'s page', () => {
    for (const [i, id] of ['pb-desk', 'pb-shelf'].entries()) pair(id, announce({ id, secret: secretOf(i + 1), firmware: '0.17.0' }, undefined).code!, id)
    updateSection('voice', { volume: 20, words: [siobhan] }, 'pb-desk')
    expect(settingsFor('pb-shelf').voice.words).toEqual([siobhan])
    expect(settingsFor('pb-shelf').voice.volume).not.toBe(20)
  })

  it('are only kept when there is something to say', () => {
    expect(tidyWords([{ word: ' Siobhan ', say: '', read: 'af' }, { word: 'Siobhan', say: ' ', read: 'voice' }, { word: '', say: 'x', read: 'voice' }, { word: 'Bob', say: '', read: 'ipa' }])).toEqual([{ word: 'Siobhan', say: '', read: 'af' }])
    expect(spokenWordsSchema.safeParse([{ word: 'Siobhan', say: '', read: '../etc' }]).success).toBe(false)
  })
})
