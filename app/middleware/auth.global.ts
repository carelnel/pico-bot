// With a portal password set, every page but the sign-in sends you there first.
export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useState<{ passwordSet: boolean; signedIn: boolean } | null>('auth', () => null)
  if (!auth.value || (auth.value.passwordSet && !auth.value.signedIn)) {
    auth.value = await $fetch<{ passwordSet: boolean; signedIn: boolean }>('/api/auth').catch(() => null)
  }
  const locked = Boolean(auth.value?.passwordSet && !auth.value.signedIn)
  if (locked && to.path !== '/login') return navigateTo({ path: '/login', query: to.path === '/' ? {} : { to: to.fullPath } })
  if (!locked && to.path === '/login') return navigateTo('/')
})
