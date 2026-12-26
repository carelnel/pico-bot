export interface UpdateProgress { version: string; from: string | null; startedAt: string; step: number; total: number; state: 'sent' | 'fetching' | 'restarting' | 'done' | 'failed'; error?: string; auto?: boolean; finishedAt?: string }
export interface RobotUpdate { id: string; name: string; online: boolean; firmware: string | null; board: string | null; state: 'current' | 'wifi' | 'cable' | 'sim'; progress: UpdateProgress | null; /** It was switched off when every robot was told to update: it does so when it is back. */ wanted?: boolean }
export interface Updates {
  firmware: string
  server: string
  release: { version: string; name: string; url: string; notes: string; publishedAt: string } | null
  canSelfUpdate: boolean
  auto: boolean
  robots: RobotUpdate[]
}

const updates = ref<Updates | null>(null)

/** Who is behind on what: every robot against the newest firmware, and this server against the newest release. */
export function useUpdates() {
  async function refresh() {
    const u = await $fetch<Updates>('/api/updates').catch(() => null)
    if (u) updates.value = u
  }
  return { updates, refresh }
}
