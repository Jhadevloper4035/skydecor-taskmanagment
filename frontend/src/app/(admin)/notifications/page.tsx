import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, CardBody, Table } from 'react-bootstrap'
import { Link } from 'react-router-dom'

import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'

type AppNotification = {
  _id: string
  title?: string
  body?: string
  createdAt?: string
  metadata?: {
    taskId?: string
    type?: string
    fromName?: string
    fromRole?: string
  }
}

const NotificationsPage = () => {
  const token = useAuthStore((state) => state.token)
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = async () => {
    if (!token) return
    setLoading(true)
    setError('')
    try {
      const res = await apiFetch<{ data: AppNotification[] }>('/notifications/unread', { token })
      setNotifications(res.data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load notifications')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [token])

  const clearAll = async () => {
    if (!token || !notifications.length) return
    await apiFetch('/notifications/read', {
      method: 'POST',
      token,
      body: JSON.stringify({ ids: notifications.map((item) => item._id) }),
    })
    setNotifications([])
  }

  return (
    <>
      <PageBreadcrumb subName="Work" title="Notifications" />
      <PageMetaData title="Notifications" />

      <Card>
        <CardBody>
          <div className="d-flex align-items-center justify-content-between gap-3 mb-3">
            <div>
              <h4 className="card-title mb-1">Notifications</h4>
              <div className="text-muted">Unread task updates assigned to you.</div>
            </div>
            <div className="d-flex align-items-center gap-2">
              <Badge bg={notifications.length ? 'danger' : 'success'}>{notifications.length} unread</Badge>
              <Button size="sm" variant="outline-secondary" onClick={load} disabled={loading}>Refresh</Button>
              <Button size="sm" onClick={clearAll} disabled={!notifications.length}>Clear All</Button>
            </div>
          </div>

          {error && <Alert variant="danger">{error}</Alert>}
          {loading ? (
            <div className="py-4 text-center">
              <Spinner className="spinner-border-sm me-2" tag="span" />
              <span className="text-muted">Loading notifications...</span>
            </div>
          ) : notifications.length ? (
            <div className="table-responsive">
              <Table hover className="mb-0 align-middle">
                <thead>
                  <tr>
                    <th style={{ minWidth: 220 }}>Notification</th>
                    <th style={{ minWidth: 260 }}>Task</th>
                    <th style={{ width: 180 }}>Time</th>
                    <th className="text-end" style={{ width: 120 }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {notifications.map((item) => (
                    <tr key={item._id}>
                      <td>
                        <div className="fw-semibold mb-1">{item.title || 'Notification'}</div>
                        <div className="d-flex flex-wrap gap-1">
                          <Badge bg="light" text="dark">From: {item.metadata?.fromName || '-'}</Badge>
                          <Badge bg="secondary">{item.metadata?.fromRole || '-'}</Badge>
                        </div>
                      </td>
                      <td>{item.body || '-'}</td>
                      <td className="text-muted text-nowrap">{item.createdAt ? new Date(item.createdAt).toLocaleString() : '-'}</td>
                      <td className="text-end">
                        {item.metadata?.taskId ? (
                          <Link to={`/tasks/${item.metadata.taskId}`} className="btn btn-sm btn-primary text-nowrap">
                            Open Task
                          </Link>
                        ) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          ) : (
            <Alert variant="info" className="mb-0">No unread notifications</Alert>
          )}
        </CardBody>
      </Card>
    </>
  )
}

export default NotificationsPage
