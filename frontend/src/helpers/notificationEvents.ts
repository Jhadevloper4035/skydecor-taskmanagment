const NOTIFICATIONS_READ_EVENT = 'app:notifications-read'

export function dispatchNotificationsRead(ids: string[], all = false) {
  if ((!ids.length && !all) || typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(NOTIFICATIONS_READ_EVENT, { detail: { ids, all } }))
}

export function subscribeToNotificationsRead(listener: (ids: string[], all: boolean) => void) {
  const handleRead = (event: Event) => {
    const detail = (event as CustomEvent<{ ids?: string[]; all?: boolean }>).detail
    const ids = detail?.ids
    if (Array.isArray(ids)) listener(ids, detail?.all === true)
  }
  window.addEventListener(NOTIFICATIONS_READ_EVENT, handleRead)
  return () => window.removeEventListener(NOTIFICATIONS_READ_EVENT, handleRead)
}
