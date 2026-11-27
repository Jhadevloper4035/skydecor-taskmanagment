import { useCallback, useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, CardBody } from 'react-bootstrap'
import { Link } from 'react-router-dom'

import IconifyIcon from '@/components/wrappers/IconifyIcon'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import { apiFetch } from '@/helpers/api'
import { dispatchNotificationsRead, subscribeToNotificationsRead } from '@/helpers/notificationEvents'
import { useAuthStore } from '@/store/authStore'
import { useNotificationStore } from '@/store/notificationStore'

type AppNotification = {
  _id: string
  title?: string
  body?: string
  createdAt?: string
  status?: string
  readAt?: string
  metadata?: {
    taskId?: string
    meetingId?: string
    projectId?: string
    type?: string
    fromName?: string
    fromRole?: string
  }
}

const NotificationsPage = () => {
  const token = useAuthStore((state) => state.token)
  const unreadCount = useNotificationStore((state) => state.unreadCount)
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(false)
  const [markingRead, setMarkingRead] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setError('')
    try {
      const res = await apiFetch<{ data: AppNotification[] }>('/notifications/history', { token })
      setNotifications(res.data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load notifications')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => subscribeToNotificationsRead((ids, all) => {
    const readIds = new Set(ids)
    setNotifications((current) => current.map((item) => (
      all || readIds.has(item._id)
        ? { ...item, status: 'read', readAt: item.readAt || new Date().toISOString() }
        : item
    )))
  }), [])

  const markNotificationsRead = useCallback(async (ids: string[], all = false) => {
    if (!token || (!all && !ids.length)) return
    setError('')
    setMarkingRead(true)
    try {
      await apiFetch('/notifications/read', {
        method: 'POST',
        token,
        body: JSON.stringify(all ? { all: true } : { ids }),
      })
      const readAt = new Date().toISOString()
      const readIds = new Set(ids)
      setNotifications((current) => current.map((item) => (
        all || readIds.has(item._id) ? { ...item, status: 'read', readAt: item.readAt || readAt } : item
      )))
      dispatchNotificationsRead(ids, all)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to mark notifications as read')
    } finally {
      setMarkingRead(false)
    }
  }, [token])

  return (
    <>
      <PageBreadcrumb subName="Work" title="Notifications" />
      <PageMetaData title="Notifications" />

      <Card>
        <CardBody>
          <div className="d-flex align-items-center justify-content-between gap-3 mb-3">
            <div>
              <h4 className="card-title mb-1">Notifications</h4>

            </div>
            <div className="d-flex align-items-center gap-2">
              <Badge bg={unreadCount ? 'danger' : 'success'}>{unreadCount} unread</Badge>
              <Button size="sm" variant="outline-primary" onClick={() => markNotificationsRead(notifications.map((item) => item._id), true)} disabled={!unreadCount || loading || markingRead}>Mark all read</Button>
              <Button size="sm" variant="outline-secondary" onClick={load} disabled={loading || markingRead}>Refresh</Button>
            </div>
          </div>

          {error && <Alert variant="danger">{error}</Alert>}
          {loading ? (
            <div className="py-4 text-center">
              <Spinner className="spinner-border-sm me-2" tag="span" />
              <span className="text-muted">Loading notifications...</span>
            </div>
          ) : notifications.length ? (
            <div className="d-grid gap-2">
              {notifications.map((item) => {
                const isRead = item.status === 'read'
                return (
                  <div key={item._id} className={`rounded border p-3 ${isRead ? 'border-light border-opacity-10 opacity-75' : 'border-primary border-opacity-50 bg-primary bg-opacity-10 shadow-sm'}`}>
                    <div className="d-flex align-items-start gap-3">
                      <div className={`avatar-sm flex-shrink-0 ${isRead ? 'opacity-75' : ''}`}>
                        <span className={`avatar-title rounded-circle ${isRead ? 'bg-soft-secondary text-secondary' : 'bg-soft-primary text-primary'}`}>
                          <IconifyIcon icon="bx:bell" className="fs-20" />
                        </span>
                      </div>
                      <div className="flex-grow-1 min-w-0">
                        <div className="d-flex align-items-center gap-2 flex-wrap mb-1">
                          <h5 className={isRead ? 'mb-0 fs-15 fw-normal' : 'mb-0 fs-15 fw-semibold'}>{item.title || 'Notification'}</h5>
                          {!isRead && <Badge bg="primary" pill>New</Badge>}
                        </div>
                        {item.body && <p className="mb-2 text-body">{item.body}</p>}
                        <div className="d-flex align-items-center gap-2 flex-wrap text-muted fs-13">
                          <span>{item.metadata?.fromName || 'System'}</span>
                          {item.metadata?.fromRole && <Badge bg="secondary" className="text-lowercase">{item.metadata.fromRole}</Badge>}
                          <span>•</span>
                          <span>{item.createdAt ? new Date(item.createdAt).toLocaleString() : '-'}</span>
                        </div>
                      </div>
                      <div className="d-flex align-items-center gap-2 flex-shrink-0">
                        {!isRead && <Button size="sm" variant="outline-secondary" onClick={() => markNotificationsRead([item._id])} disabled={markingRead}>Mark read</Button>}
                        {item.metadata?.taskId ? (
                          <Link to={`/tasks/${item.metadata.taskId}`} className="btn btn-sm btn-primary text-nowrap">Open task</Link>
                        ) : item.metadata?.projectId ? (
                          <Link to={`/projects/${item.metadata.projectId}`} className="btn btn-sm btn-primary text-nowrap">Open project</Link>
                        ) : item.metadata?.meetingId ? (
                          <Link to="/meetings" className="btn btn-sm btn-primary text-nowrap">Open meeting</Link>
                        ) : null}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <Alert variant="info" className="mb-0">No notifications yet</Alert>
          )}
        </CardBody>
      </Card>
    </>
  )
}

export default NotificationsPage
