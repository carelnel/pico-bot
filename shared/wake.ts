// Wake words: the robot streams its microphone to the server, and the speech service listens for
// the wake word. Shared by the portal's Wake word page and the server.

export const WAKE_PORT = 8097

export const wakePresets = [
  { key: 'hey_jarvis', label: 'Hey Jarvis', note: 'The most reliable of the built-in words.' },
  { key: 'alexa', label: 'Alexa', note: 'Short and snappy. Also wakes any Echo in the room.' },
  { key: 'hey_mycroft', label: 'Hey Mycroft', note: 'From the Mycroft open-source assistant.' },
  { key: 'hey_rhasspy', label: 'Hey Rhasspy', note: 'From the Rhasspy voice assistant.' },
]

export const wakePhraseIdeas = ['Hey Pico', 'Okay Pico', 'Hey Robot', 'Hey Buddy', 'Computer', 'Hey Sparky']

/** What the robot and the server send each other on the wake word connection (TCP, port 8097).
 *  Robot to server: a JSON hello line, then frames of 1 type byte ("A" sound, "J" JSON), a 2-byte
 *  little-endian length, and the bytes. Server to robot: one JSON object per line. */
export type WakeEvent =
  | { event: 'hello'; ok: boolean; message?: string; chime?: boolean }
  /** (`talk`: this begins or goes on with a conversation, not just one question.) */
  | { event: 'wake'; talk?: boolean }
  | { event: 'thinking'; heard?: string }
  | { event: 'reply'; say: string; expression: string; chest: string; gesture: string; audio: unknown; after?: string; followUp?: boolean }
  | { event: 'idle' }
  /** It is listening again by itself: the conversation goes on, or it asked something. */
  | { event: 'again'; talk?: boolean }
