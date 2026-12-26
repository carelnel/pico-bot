export interface Auth {
  passwordSet: boolean
  signedIn: boolean
  notifyKey: string | null
  /** Somebody with a guest link: Remote is all they get. */
  guest: { name: string; until: string; day: boolean } | null
}

/** Who is using this browser, as the sign-in check of the pages last heard. */
export const useAuth = () => useState<Auth | null>('auth', () => null)
/** True in the browser of somebody with a guest link: leave out what leads to other pages. */
export const useIsGuest = () => computed(() => Boolean(useAuth().value?.guest))
