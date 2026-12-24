import { toNodeListener } from 'h3'
import { fromFunnel, startDoor, viaDoor } from '../utils/door'

export default defineNitroPlugin((nitroApp) => {
  // The robots' door (8098): the same handlers, behind a door that lets only paired robots through.
  startDoor(toNodeListener(nitroApp.h3App))
  // The portal's own port is not for the internet. If a tunnel is pointed at it by mistake, what
  // comes in through Tailscale Funnel is turned away here, before any page or route sees it.
  nitroApp.hooks.hook('request', (event) => {
    if (viaDoor(event) || !fromFunnel(event.node.req)) return
    const res = event.node.res
    res.statusCode = 403
    res.setHeader('content-type', 'text/plain; charset=utf-8')
    res.end('This is the Pico-Bot portal, and it is not open to the internet. Point the tunnel at the robots\' door instead (port 8098): see the "Away from home" page in the portal.')
  })
})
