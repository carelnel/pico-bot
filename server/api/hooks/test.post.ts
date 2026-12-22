import { fireHook } from '../../utils/hooks'

// Sends one made-up event to the address on the page, so you can see it arrive.
export default defineEventHandler(() => fireHook('test', null, { text: 'Hello from Pico-Bot.' }, true))
