// What a robot says after switching something, and when it is asked how things are.
import { describe, expect, it } from 'vitest'
import type { HomeAsk } from '../shared/home'
import { answerWords, doneWords, goneWords } from '../shared/homeWords'
import type { HomeStates } from '../shared/homeWords'
import { matchHome } from '../shared/home'
import { home, rawHome } from './home'

const house = home()
const now = (changes: Record<string, string> = {}): HomeStates => new Map(rawHome.states.map((s) => [s.entity_id, { state: changes[s.entity_id] ?? s.state, attributes: s.attributes }]))
const heard = (text: string): HomeAsk => matchHome(text, 'Pico', [], house)!.home!
const things = (ask: HomeAsk) => ask.ids.map((id) => house.devices.find((d) => d.id === id)!)
const answer = (text: string, changes?: Record<string, string>) => answerWords(heard(text), things(heard(text)), now(changes), String)
const done = (text: string) => doneWords(heard(text), things(heard(text)))

describe('what it says it did', () => {
  it('fits one thing and several', () => {
    expect(done('turn on the kitchen light')).toBe('The kitchen lights are on.')
    expect(done('turn off the coffee machine')).toBe('The coffee machine is off.')
    expect(done('close the living room blinds')).toBe('The living room blinds are closing.')
    expect(done('set the bedroom heating to 21 degrees')).toBe('The bedroom heating is set to twenty-one degrees.')
  })
  it('says what isn\'t there', () => {
    expect(goneWords(things(heard('turn on the kitchen light')))).toMatch(/^The kitchen .+ and the kitchen .+ aren't answering\.$/)
    expect(goneWords([])).toBe('')
  })
})

describe('what it answers', () => {
  it('yes or no about one thing', () => {
    expect(answer('is the garage door open')).toBe('No, the garage door is closed.')
    expect(answer('is the garage door open', { 'cover.garage': 'open' })).toBe('Yes, the garage door is open.')
    expect(answer('is the front door locked')).toBe('Yes, the front door is locked.')
    expect(answer('is the front door locked', { 'lock.front': 'unavailable' })).toBe('The front door isn\'t answering.')
  })
  it('names the ones that are', () => {
    expect(answer('which lights are on')).toBe('The kitchen counter is on.')
    expect(answer('which lights are on', { 'light.kitchen_counter': 'off' })).toBe('None of the lights are on.')
    expect(answer('are any windows open')).toMatch(/^Yes, .*kitchen window is open\.$/)
  })
  it('reads a number', () => {
    expect(answer('what\'s the temperature in the bedroom')).toBe('It\'s 21.4 degrees in the bedroom.')
  })
})
