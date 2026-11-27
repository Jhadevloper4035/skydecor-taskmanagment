import { useEffect, useState } from 'react'
import { Button, Col, Dropdown, DropdownItem, DropdownMenu, DropdownToggle, Row } from 'react-bootstrap'
import { toast } from 'react-toastify'
import { useNavigate } from 'react-router-dom'

import IconifyIcon from '@/components/wrappers/IconifyIcon'
import SimplebarReactClient from '@/components/wrappers/SimplebarReactClient'
import { apiFetch } from '@/helpers/api'
import { dispatchNotificationsRead, subscribeToNotificationsRead } from '@/helpers/notificationEvents'
import { useAuthStore } from '@/store/authStore'
import { useNotificationStore } from '@/store/notificationStore'

type AppNotification = {
  _id: string
  title?: string
  body?: string
  createdAt?: string
  metadata?: {
    taskId?: string
    meetingId?: string
    projectId?: string
  }
}

const NotificationItem = ({ notification, onOpen }: { notification: AppNotification; onOpen: (notification: AppNotification) => void }) => {
  const { title, body, createdAt } = notification
  return (
    <DropdownItem as="button" type="button" onClick={() => onOpen(notification)} className="py-3 border-bottom text-wrap text-start w-100">
      <div className="d-flex">
        <div className="flex-shrink-0">
          <div className="avatar-sm me-2">
            <span className="avatar-title bg-soft-info text-info fs-20 rounded-circle">
              <IconifyIcon icon="bx:bell" />
            </span>
          </div>
        </div>
        <div className="flex-grow-1">
          <p className="mb-0 fw-semibold">{title || 'Notification'}</p>
          {body && <p className="mb-0 text-wrap">{body}</p>}
          {createdAt && <p className="mb-0 text-muted fs-12">{new Date(createdAt).toLocaleString()}</p>}
        </div>
      </div>
    </DropdownItem>
  )
}

const Notifications = () => {
  const navigate = useNavigate()
  const token = useAuthStore((state) => state.token)
  const unreadCount = useNotificationStore((state) => state.unreadCount)
  const [notificationList, setNotificationList] = useState<AppNotification[]>([])

  const load = async () => {
    if (!token) return setNotificationList([])
    const res = await apiFetch<{ data: AppNotification[] }>('/notifications/unread', { token })
    setNotificationList(res.data)
  }

  useEffect(() => {
    load().catch(() => setNotificationList([]))
    const timer = window.setInterval(() => load().catch(() => setNotificationList([])), 15000)
    const unsubscribe = subscribeToNotificationsRead(() => load().catch(() => setNotificationList([])))
    return () => {
      window.clearInterval(timer)
      unsubscribe()
    }
  }, [token])

  const markRead = async (ids: string[], all = false) => {
    if (!token || (!all && !ids.length)) return
    await apiFetch('/notifications/read', {
      method: 'POST',
      token,
      body: JSON.stringify(all ? { all: true } : { ids }),
    })
    setNotificationList((current) => all ? [] : current.filter((item) => !ids.includes(item._id)))
    dispatchNotificationsRead(ids, all)
  }

  const openNotification = async (notification: AppNotification) => {
    try {
      await markRead([notification._id])
      if (notification.metadata?.taskId) navigate(`/tasks/${notification.metadata.taskId}`)
      else if (notification.metadata?.projectId) navigate(`/projects/${notification.metadata.projectId}`)
      else if (notification.metadata?.meetingId) navigate('/meetings')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to mark notification as read')
    }
  }

  const clearAll = async () => {
    try {
      await markRead(notificationList.map((item) => item._id), true)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to mark notifications as read')
    }
  }

  return (
    <Dropdown className="topbar-item" align={'end'}>
      <DropdownToggle as="button" onClick={() => load().catch(() => setNotificationList([]))} className="content-none topbar-button position-relative" aria-haspopup="true" aria-label={`Notifications, ${unreadCount} unread`}>
        <IconifyIcon icon="iconamoon:notification-duotone" className="fs-24 align-middle" />
        {unreadCount > 0 && (
          <span className="position-absolute topbar-badge fs-10 translate-middle badge bg-danger rounded-pill">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </DropdownToggle>
      <DropdownMenu className="py-0 dropdown-lg">
        <div className="p-3 border-top-0 border-start-0 border-end-0 border-dashed border">
          <Row className="align-items-center">
            <Col>
              <h6 className="m-0 fs-16 fw-semibold"> Notifications</h6>
            </Col>
            <Col xs="auto">
              <button type="button" className="btn btn-link p-0 text-dark text-decoration-underline" onClick={clearAll}>
                <small>Clear All</small>
              </button>
            </Col>
          </Row>
        </div>
        <SimplebarReactClient style={{ maxHeight: 280 }}>
          {notificationList.length ? notificationList.map((notification) => (
            <NotificationItem key={notification._id} notification={notification} onOpen={openNotification} />
          )) : <div className="py-4 text-center text-muted">No unread notifications</div>}
        </SimplebarReactClient>
        <div className="text-center py-3">
          <Button size="sm" variant="primary" className="icons-center" onClick={() => load().catch(() => setNotificationList([]))}>
            Refresh
            <IconifyIcon icon="bx:refresh" className="ms-2" />
          </Button>
        </div>
      </DropdownMenu>
    </Dropdown>
  )
}

export default Notifications
