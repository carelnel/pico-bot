import { useMediaQuery } from '@vueuse/core'

const open = ref(false)

/**
 * The conversations next to a robot, on the pages that are about one. Open on one page is open on
 * the next, until the portal is reloaded: what was said should not turn up on a screen by itself.
 */
export function useChatPanel() {
  // From this width on there is a column beside the robot; below it the chat opens under its face.
  const beside = useMediaQuery('(min-width: 1024px)')
  return { open, beside }
}
