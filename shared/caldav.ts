/** A calendar found on a CalDAV server. */
export interface FoundCalendar {
  name: string
  url: string
  /** Shared with you to look at: new events can't be put in it. */
  readOnly: boolean
}

/** The services whose address is the same for everybody. */
export const calendarServices = [
  { key: 'icloud', label: 'iCloud', url: 'https://caldav.icloud.com', user: 'Your Apple Account e-mail address', password: 'Make an app-specific password at account.apple.com, under Sign-In and Security.' },
  { key: 'fastmail', label: 'Fastmail', url: 'https://caldav.fastmail.com', user: 'Your Fastmail e-mail address', password: 'Make an app password in Fastmail, under Settings, Privacy & Security.' },
  { key: 'other', label: 'Nextcloud or another', url: '', user: 'Your user name there', password: 'Make an app password; don\'t use your main one.' },
] as const
