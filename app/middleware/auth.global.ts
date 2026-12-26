import type { Auth } from '~/composables/useAuth'

// With a portal password set, every page but the sign-in sends you there first. Somebody with a
// guest link stays on Remote, in a page without the rest of the portal around it.
export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuth()
  // The page a guest link opens settles who this is by itself.
  if (to.path === '/guest') return
  if (!auth.value || (auth.value.passwordSet && !auth.value.signedIn)) {
    auth.value = await $fetch<Auth>('/api/auth').catch(() => null)
  }
  const locked = Boolean(auth.value?.passwordSet && !auth.value.signedIn)
  if (locked && auth.value!.guest && to.path !== '/login') {
    if (to.path !== '/remote') return navigateTo('/remote')
    return setPageLayout('guest')
  }
  if (locked && to.path !== '/login') return navigateTo({ path: '/login', query: to.path === '/' ? {} : { to: to.fullPath } })
  if (!locked && to.path === '/login') return navigateTo('/')
})
