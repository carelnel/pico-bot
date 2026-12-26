// Backups: the parts one is made of (each can be put back by itself), and the places a copy can go.

export const backupParts = [
  { key: 'settings', label: 'Settings', about: 'Every page of settings, each robot\'s own included, and your keys' },
  { key: 'robots', label: 'Robots', about: 'Which robots are paired, and their names and rooms. A robot that isn\'t in the backup has to be paired again' },
  { key: 'reminders', label: 'Reminders, alarms and habits', about: '' },
  { key: 'lists', label: 'Your lists', about: '' },
  { key: 'memories', label: 'Things it remembers', about: '' },
  { key: 'calendar', label: 'The robot\'s own calendar', about: '' },
  { key: 'personalities', label: 'Personalities you wrote', about: 'Ones you made since stay as they are' },
  { key: 'rest', label: 'Everything else', about: 'Saved looks, pictures for its face, quiz scores, stories you wrote, badges' },
] as const
export type BackupPart = (typeof backupParts)[number]['key']
export const backupPartKeys = backupParts.map((p) => p.key) as [BackupPart, ...BackupPart[]]

export interface BackupLook {
  version: string
  madeAt: string
  parts: { key: BackupPart; count: number }[]
}

/** Where a copy of each day's backup goes. */
export const placeKinds = [
  { key: 'smb', label: 'Network drive', about: 'A NAS, a router with a disk, or a shared folder on a Windows PC or a Mac' },
  { key: 'webdav', label: 'Cloud folder', about: 'Nextcloud, ownCloud, Koofr, a Synology NAS or anything else that speaks WebDAV' },
  { key: 'folder', label: 'Folder on the server', about: 'For a drive that is already connected to the server, under /mnt or /media' },
] as const
export type PlaceKind = (typeof placeKinds)[number]['key']

export interface Place {
  kind: PlaceKind
  /** smb: the machine's name or IP address. webdav: the web address. folder: the full path. */
  address: string
  /** smb only: the shared folder on that machine. */
  share: string
  /** A folder in there, "Backups/pico-bot". Empty: right at the top. */
  folder: string
  user: string
  password: string
  /** Copies are locked with this. Empty: they are not locked. */
  lock: string
}

/** What the portal may know: whether there are passwords, not what they are. */
export type PublicPlace = Omit<Place, 'password' | 'lock'> & { passwordSet: boolean; locked: boolean }

export interface CopiesState {
  place: PublicPlace | null
  /** The last copy that arrived. */
  lastAt: string | null
  lastName: string
  /** Why the last try didn't work, or ''. */
  error: string
  failingSince: string | null
  busy: boolean
  /** Something to know about a place that does work (it is on the server's own disk). */
  note: string
}
export interface CopyFile { name: string; bytes: number }

/** Services whose WebDAV address can be filled in from less than the whole of it. */
export const cloudServices = [
  { key: 'nextcloud', label: 'Nextcloud or ownCloud', ask: 'Your cloud\'s address', placeholder: 'cloud.example.com', help: 'Make an app password for it under Settings, Security in your cloud, and use that here.' },
  { key: 'koofr', label: 'Koofr', ask: '', placeholder: '', help: 'Koofr wants an app password here, which you make in its web app: your ordinary password does not work. The user name is your e-mail address.' },
  { key: 'other', label: 'Another WebDAV address', ask: 'WebDAV address', placeholder: 'https://nas.local:5006/home', help: 'On a Synology NAS: install the WebDAV Server package, and use its https port (usually 5006).' },
] as const
export type CloudService = (typeof cloudServices)[number]['key']

/** The WebDAV address of a service, from what was typed. Empty when it isn't enough yet. */
export function cloudAddress(service: CloudService, typed: string, user: string): string {
  if (service === 'koofr') return 'https://app.koofr.net/dav/Koofr'
  const text = typed.trim().replace(/\/+$/, '')
  if (!text) return ''
  const url = /^https?:\/\//i.test(text) ? text : `https://${text}`
  if (service === 'other' || /\/remote\.php\//.test(url)) return url
  return user.trim() ? `${url}/remote.php/dav/files/${encodeURIComponent(user.trim())}` : ''
}
export const serviceOf = (address: string): CloudService => (address.startsWith('https://app.koofr.net/') ? 'koofr' : /\/remote\.php\//.test(address) ? 'nextcloud' : 'other')
