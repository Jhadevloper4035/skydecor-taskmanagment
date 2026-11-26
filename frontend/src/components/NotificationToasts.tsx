import { useEffect, useRef } from 'react'
import { toast } from 'react-toastify'

import { apiFetch } from '@/helpers/api'
import { subscribeToNotificationsRead } from '@/helpers/notificationEvents'
import { useAuthStore } from '@/store/authStore'
import { useNotificationStore } from '@/store/notificationStore'

type AppNotification = {
  _id: string
  title?: string
  body?: string
}

const NotificationToasts = () => {
  const token = useAuthStore((state) => state.token)
  const shown = useRef(new Set<string>())
  const loadVersion = useRef(0)
  const initialized = useRef(false)

  useEffect(() => {
    if (!token) {
      useNotificationStore.getState().setUnreadCount(0)
      initialized.current = false
      shown.current.clear()
      return
    }
    let stopped = false

    const load = async () => {
      const version = ++loadVersion.current
      try {
        const res = await apiFetch<{ data: AppNotification[]; unreadCount: number }>('/notifications/unread', { token })
        if (stopped || version !== loadVersion.current) return
        useNotificationStore.getState().setUnreadCount(res.unreadCount)

        if (!initialized.current) {
          res.data.forEach((item) => shown.current.add(item._id))
          initialized.current = true
          return
        }

        res.data.forEach((item) => {
          if (shown.current.has(item._id)) return
          shown.current.add(item._id)
          toast.info(`${item.title || 'Update'}${item.body ? `: ${item.body}` : ''}`, { toastId: item._id })
        })
      } catch {
        // Notification polling should never interrupt the current page.
      }
    }

    const unsubscribe = subscribeToNotificationsRead((ids, all) => {
      if (all) {
        loadVersion.current += 1
        shown.current.forEach((id) => toast.dismiss(id))
        shown.current.clear()
        useNotificationStore.getState().setUnreadCount(0)
        load()
        return
      }
      ids.forEach((id) => {
        shown.current.add(id)
        toast.dismiss(id)
      })
      load()
    })
    load()
    const timer = window.setInterval(load, 15000)
    return () => {
      stopped = true
      window.clearInterval(timer)
      unsubscribe()
    }
  }, [token])

  return null
}

export default NotificationToasts
