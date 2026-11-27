import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, CardBody } from 'react-bootstrap'
import { Link } from 'react-router-dom'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'

type Reminder = { _id: string; title: string; body: string; createdAt: string; metadata?: { taskId?: string; meetingId?: string; projectId?: string } }

export default function DashboardReminders() {
  const token = useAuthStore((state) => state.token)
  const [items, setItems] = useState<Reminder[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const load = useCallback(async () => {
    if (!token) return
    try { const result = await apiFetch<{ data: Reminder[] }>('/notifications/reminders', { token }); setItems(result.data); setError('') }
    catch { setError('Unable to load reminders.') }
  }, [token])
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 60_000); return () => window.clearInterval(timer) }, [load])
  const dismiss = async (id: string) => {
    setBusy(id)
    try { await apiFetch('/notifications/read', { method: 'POST', token, body: JSON.stringify({ ids: [id] }) }); setItems((current) => current.filter((item) => item._id !== id)) }
    catch { setError('Unable to mark the reminder as read.') }
    finally { setBusy('') }
  }
  return <Card className="mb-4"><CardBody>
    <div className="d-flex justify-content-between align-items-center gap-2 mb-3"><h4 className="card-title mb-0">Task &amp; Meeting Reminders</h4><Link to="/notifications" className="btn btn-sm btn-outline-primary">All notifications</Link></div>
    {error && <Alert variant="warning" role="alert">{error}</Alert>}
    {!items.length ? <p className="text-muted mb-0">No unread reminders.</p> : items.map((item) => {
      const destination = item.metadata?.taskId ? `/tasks/${item.metadata.taskId}` : item.metadata?.projectId ? `/projects/${item.metadata.projectId}` : item.metadata?.meetingId ? `/meetings/${item.metadata.meetingId}` : '/notifications'
      return <div className="border rounded p-3 mb-2" key={item._id}><div className="d-flex justify-content-between gap-2 flex-wrap"><strong>{item.title}</strong><small className="text-muted">{new Date(item.createdAt).toLocaleString()}</small></div><div className="my-2">{item.body}</div><div className="d-flex gap-2"><Link to={destination} className="btn btn-sm btn-outline-primary">View</Link><Button size="sm" variant="outline-secondary" disabled={!!busy} onClick={() => void dismiss(item._id)}>Mark read</Button></div></div>
    })}
  </CardBody></Card>
}
