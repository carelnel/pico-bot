// Shows the notifications your Pico-Bot server sends to this phone or computer, also while the
// portal is closed. It does nothing else: pages are never kept or changed by it.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let note = {}
  try {
    note = event.data.json()
  } catch { /* shown as a plain hello below */ }
  const actions = (note.actions || []).slice(0, 2)
  event.waitUntil(self.registration.showNotification(note.title || 'Your robot', {
    body: note.body || '',
    tag: note.tag,
    icon: '/icon-192.png',
    actions: actions.map((a, i) => ({ action: String(i), title: a.title })),
    data: { open: note.open || '/today', actions },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const { open, actions } = event.notification.data || {}
  const action = (actions || [])[Number(event.action)]
  if (event.action !== '' && action) {
    event.waitUntil(fetch(action.url, { method: 'POST' }).then((r) => {
      if (!r.ok) throw new Error(String(r.status))
    }).catch(() => self.registration.showNotification('That didn\'t go through', { body: 'Your server could not be reached from here.', icon: '/icon-192.png' })))
    return
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const here = windows.find((w) => new URL(w.url).pathname === open) || windows[0]
    if (here) {
      await here.focus()
      return here.navigate ? here.navigate(open).catch(() => null) : null
    }
    return self.clients.openWindow(open || '/today')
  })())
})
