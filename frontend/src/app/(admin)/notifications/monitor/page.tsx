import { useCallback, useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, CardBody, Col, Form, Row, Table } from 'react-bootstrap'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import InfoTooltip from '@/components/InfoTooltip'

type Delivery = { _id: string; user?: { name?: string; email?: string; status?: string }; recipientEmail?: string; channel: string; title?: string; status: string; createdAt: string; sentAt?: string; failedAt?: string; nextAttemptAt?: string; deliveryAttempts?: number; failureCode?: string; metadata?: { type?: string; template?: string } }
type MonitorData = { items: Delivery[]; total: number; page: number; limit: number; emailConfigured: boolean; counts: { _id: { channel: string; status: string }; count: number }[] }
type ServiceHealth = { database: string; storage: { status: string; checkedAt?: string }; workers: Record<string, { status: string; lastCompletedAt?: string }>; emailConfigured: boolean; pendingNotificationRecords: Record<string, number>; email: { lastAcceptedAt?: string; lastFailureAt?: string; failureCode?: string; failedCount: number } }
const date = (value?: string) => value ? new Date(value).toLocaleString() : '—'
const emailType = (item: Delivery) => {
  const type = item.metadata?.type || ''
  if (item.metadata?.template === 'welcome') return 'Welcome'
  if (type === 'auth.password-reset') return 'Password reset'
  if (type.startsWith('meeting.') || type.startsWith('project.meeting.')) return 'Meeting'
  if (type.startsWith('task.')) return 'Task'
  if (type.startsWith('project.')) return 'Project'
  if (type.startsWith('milestone.')) return 'Milestone'
  return 'Other'
}

const NotificationMonitor = () => {
  const isSuperadmin = useAuthStore((state) => state.user?.role === 'superadmin')
  const [health, setHealth] = useState<ServiceHealth>()
  const [healthLoading, setHealthLoading] = useState(true)
  const [healthError, setHealthError] = useState(false)
  const [type, setType] = useState('all')
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<MonitorData>()
  const [loading, setLoading] = useState(true)
  const [retrying, setRetrying] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const query = new URLSearchParams({ channel: 'email', status, type, search, page: String(page) })
      const response = await apiFetch<{ data: MonitorData }>(`/notifications/monitor?${query}`)
      setData(response.data)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to load notifications') }
    finally { setLoading(false) }
  }, [type, status, search, page])

  useEffect(() => { load() }, [load])
  const loadHealth = useCallback(async () => {
    if (!isSuperadmin) return
    setHealthLoading(true); setHealthError(false)
    try {
      const result = await apiFetch<{ data: ServiceHealth }>('/notifications/service-health')
      setHealth(result.data)
    } catch {
      setHealth(undefined); setHealthError(true)
    } finally { setHealthLoading(false) }
  }, [isSuperadmin])
  useEffect(() => { void loadHealth() }, [loadHealth])

  const retry = async (item: Delivery) => {
    if (!window.confirm('Queue this failed email for another attempt? The recipient may receive a duplicate if the previous attempt succeeded without confirmation.')) return
    setRetrying(item._id); setError(''); setMessage('')
    try {
      await apiFetch(`/notifications/monitor/${item._id}/retry`, { method: 'POST' })
      setMessage('Email queued for retry. Delivery is not yet confirmed; the worker checks the queue every five minutes.')
      await load()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to queue retry') }
    finally { setRetrying('') }
  }
  const statusColor = (status: string) => ['connected', 'reachable', 'healthy'].includes(status) ? 'success' : ['unreachable', 'unhealthy', 'disconnected'].includes(status) ? 'danger' : 'warning'
  const count = (channelName: string, statuses: string[]) => data?.counts.filter((entry) => entry._id.channel === channelName && statuses.includes(entry._id.status)).reduce((sum, entry) => sum + entry.count, 0) ?? 0

  return <>
    <PageBreadcrumb subName="Superadmin" title="Notification Monitor" />
    <PageMetaData title="Notification Monitor" />
    <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3"><div><h3 className="mb-1">Notification Monitor<InfoTooltip label="Notification Monitor" text="Monitor email notifications and delivery attempts." /></h3></div><Button variant="outline-primary" onClick={() => { void load(); void loadHealth() }} disabled={loading || healthLoading}>Refresh</Button></div>
    {error && <Alert variant="danger" role="alert">{error}</Alert>}
    {message && <Alert variant="success" role="status">{message}</Alert>}
    {isSuperadmin && healthLoading && !health && <p role="status" className="text-muted">Loading service status…</p>}
    {isSuperadmin && healthError && <Alert variant="warning" role="alert">Unable to load service status. Use Refresh to try again.</Alert>}
    {health && <>
      <div className="d-flex align-items-center mb-3"><h4 className="mb-0">Service status</h4><InfoTooltip label="service status" text="Service checks report the most recent state observed by this application process." /></div>
      <Row className="g-3 mb-3">
        <Col sm={6} xl={3}><Card className="h-100 mb-0 border-0 shadow-sm"><CardBody><div className="d-flex justify-content-between gap-2"><div><div className="text-muted">Database<InfoTooltip label="database status" text="Current application database connection state." /></div><Badge bg={statusColor(health.database)} className="mt-2 text-capitalize">{health.database}</Badge></div><span className="avatar-md rounded-circle bg-primary bg-opacity-10 text-primary d-inline-flex align-items-center justify-content-center"><IconifyIcon icon="bx:data" className="fs-24" /></span></div></CardBody></Card></Col>
        <Col sm={6} xl={3}><Card className="h-100 mb-0 border-0 shadow-sm"><CardBody><div className="d-flex justify-content-between gap-2"><div><div className="text-muted">Email configuration<InfoTooltip label="email configuration" text="Configuration alone does not confirm that the mail server is reachable or that email is delivered." /></div><Badge bg={health.emailConfigured ? 'primary' : 'warning'} text={health.emailConfigured ? undefined : 'dark'} className="mt-2">{health.emailConfigured ? 'Configured' : 'Not configured'}</Badge><div className="text-muted small mt-2">Last accepted: {date(health.email.lastAcceptedAt)}<InfoTooltip label="last accepted email" text="The mail server accepted the message; this does not confirm delivery to the recipient." /></div></div><span className="avatar-md rounded-circle bg-primary bg-opacity-10 text-primary d-inline-flex align-items-center justify-content-center"><IconifyIcon icon="bx:envelope" className="fs-24" /></span></div></CardBody></Card></Col>
        <Col sm={6} xl={3}><Card className="h-100 mb-0 border-0 shadow-sm"><CardBody><div className="d-flex justify-content-between gap-2"><div><div className="text-muted">Storage bucket<InfoTooltip label="storage bucket" text="The bucket reachability check does not test uploads or downloads." /></div><Badge bg={statusColor(health.storage.status)} className="mt-2 text-capitalize">{health.storage.status}</Badge><div className="text-muted small mt-2">Last checked: {date(health.storage.checkedAt)}</div></div><span className="avatar-md rounded-circle bg-primary bg-opacity-10 text-primary d-inline-flex align-items-center justify-content-center"><IconifyIcon icon="bx:cloud" className="fs-24" /></span></div></CardBody></Card></Col>
        <Col sm={6} xl={3}><Card className="h-100 mb-0 border-0 shadow-sm"><CardBody><div className="d-flex justify-content-between gap-2"><div><div className="text-muted">Failed emails<InfoTooltip label="failed emails" text="Review failed emails in the list below and retry eligible messages." /></div><div className={`fs-3 fw-semibold mt-1 ${health.email.failedCount ? 'text-danger' : ''}`}>{health.email.failedCount}</div>{health.email.failedCount > 0 && <div className="text-muted small">Latest: {date(health.email.lastFailureAt)} · {health.email.failureCode || 'Unknown error'}</div>}</div><span className={`avatar-md rounded-circle bg-${health.email.failedCount ? 'danger' : 'success'} bg-opacity-10 text-${health.email.failedCount ? 'danger' : 'success'} d-inline-flex align-items-center justify-content-center`}><IconifyIcon icon="bx:error-circle" className="fs-24" /></span></div></CardBody></Card></Col>
      </Row>
      <Card className="border-0 shadow-sm"><CardBody><div className="d-flex align-items-center mb-3"><h4 className="card-title mb-0">Worker scans</h4><InfoTooltip label="worker scans" text="A successful scan does not confirm that individual notifications were delivered." /></div>{Object.keys(health.workers).length ? <div className="d-flex flex-wrap gap-2">{Object.entries(health.workers).map(([name, worker]) => <div key={name} className="border rounded px-3 py-2 d-flex align-items-center gap-2"><span className="text-capitalize">{name}</span><Badge bg={statusColor(worker.status)} className="text-capitalize">{worker.status}</Badge><InfoTooltip label={`${name} worker`} text={`Last completed scan: ${date(worker.lastCompletedAt)}.`} /></div>)}</div> : <span className="text-muted">No workers have started.</span>}</CardBody></Card>
      {Object.values(health.pendingNotificationRecords || {}).some(Boolean) && <Alert variant="warning">Notifications waiting to be queued: {Object.entries(health.pendingNotificationRecords).filter(([, count]) => count).map(([type, count]) => `${count} ${type}`).join(', ')}.<InfoTooltip label="queued notifications" text="The service will retry these notifications automatically." /></Alert>}
    </>}
    {data && !data.emailConfigured && <Alert variant="warning">Email is not configured. Configure SMTP before retrying failed emails.</Alert>}
    <Row className="g-3 mb-3">
      {[
        { label: 'Total emails', value: count('email', ['pending', 'processing', 'sent', 'delivered', 'read', 'failed', 'cancelled']), icon: 'bx:envelope', color: 'primary' },
        { label: 'Accepted by server', value: count('email', ['sent', 'delivered', 'read']), icon: 'bx:check-circle', color: 'success' },
        { label: 'Failed emails', value: count('email', ['failed']), icon: 'bx:error-circle', color: 'danger' },
        { label: 'Pending emails', value: count('email', ['pending', 'processing']), icon: 'bx:time-five', color: 'warning' },
      ].map((item) => <Col sm={6} xl={3} key={item.label}><Card className="h-100 mb-0 border-0 shadow-sm"><CardBody><div className="d-flex justify-content-between align-items-center"><div><div className="text-muted">{item.label}{item.label === 'Accepted by server' && <InfoTooltip label="accepted by server" text="The mail server accepted these messages; delivery to recipients is not confirmed." />}</div><div className="fs-3 fw-semibold mt-1">{loading && !data ? '—' : item.value}</div></div><span className={`avatar-md rounded-circle bg-${item.color} bg-opacity-10 text-${item.color} d-inline-flex align-items-center justify-content-center`}><IconifyIcon icon={item.icon} className="fs-24" /></span></div></CardBody></Card></Col>)}
    </Row>
    <Card><CardBody>
      <div className="d-flex flex-wrap gap-3 align-items-end mb-3">
        <Form.Group><Form.Label htmlFor="monitor-type">Email type</Form.Label><Form.Select id="monitor-type" value={type} onChange={(e) => { setType(e.target.value); setPage(1) }}><option value="all">All types</option>{[['welcome', 'Welcome'], ['password-reset', 'Password reset'], ['task', 'Task'], ['project', 'Project'], ['milestone', 'Milestone'], ['meeting', 'Meeting'], ['other', 'Other']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Form.Select></Form.Group>
        <Form.Group><Form.Label htmlFor="monitor-status">Status</Form.Label><Form.Select id="monitor-status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}><option value="all">All statuses</option>{['pending', 'processing', 'sent', 'delivered', 'read', 'failed', 'cancelled'].map((value) => <option key={value} value={value}>{value}</option>)}</Form.Select></Form.Group>
        <Form.Group><Form.Label htmlFor="monitor-search">Subject</Form.Label><Form.Control id="monitor-search" placeholder="Search subject" value={searchInput} maxLength={100} onChange={(e) => setSearchInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setSearch(searchInput); setPage(1) } }} /></Form.Group><Button variant="outline-primary" onClick={() => { setSearch(searchInput); setPage(1) }}>Search</Button>
      </div>
      <div className="d-flex align-items-center mb-3"><h4 className="card-title mb-0">Email deliveries</h4><InfoTooltip label="email deliveries" text="The cards show all recorded emails. Password reset emails are recorded from this update onward." /></div>
      {loading ? <p role="status">Loading emails…</p> : !data?.items.length ? <Alert variant="info" className="mb-0">No emails match these filters.</Alert> : <div className="table-responsive"><Table hover className="align-middle"><thead><tr><th>Recipient</th><th>Subject</th><th>Type</th><th>Status</th><th>Attempts</th><th>Created</th><th>Last result</th><th>Action</th></tr></thead><tbody>{data.items.map((item) => <tr key={item._id}><td>{item.user?.name || 'Unknown user'}<div className="text-muted small">{item.recipientEmail || 'Address not recorded'}{item.user?.status && item.user.status !== 'active' ? ` (${item.user.status})` : ''}</div></td><td>{item.title || 'Notification'}</td><td>{emailType(item)}</td><td><Badge bg={item.status === 'failed' ? 'danger' : item.status === 'pending' || item.status === 'processing' ? 'warning' : item.status === 'cancelled' ? 'secondary' : 'success'}>{item.status}</Badge></td><td>{item.deliveryAttempts ?? 0}</td><td>{date(item.createdAt)}</td><td>{item.failureCode ? <><span>{item.failureCode}</span>{item.nextAttemptAt && <div className="text-muted small">Next retry: {date(item.nextAttemptAt)}</div>}</> : item.sentAt ? `Accepted: ${date(item.sentAt)}` : '—'}</td><td>{item.status === 'failed' && (item.metadata?.type === 'auth.password-reset' ? <span className="text-muted small">Request a new code</span> : <Button size="sm" variant="outline-primary" disabled={!data.emailConfigured || item.user?.status !== 'active' || !!retrying} onClick={() => retry(item)}>{retrying === item._id ? 'Queuing…' : 'Retry'}</Button>)}</td></tr>)}</tbody></Table></div>}
      {data && <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-3"><span className="text-muted small">{data.total} result{data.total === 1 ? '' : 's'} · Page {page}</span><div className="d-flex gap-2"><Button size="sm" variant="outline-secondary" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" variant="outline-secondary" disabled={page * data.limit >= data.total || loading} onClick={() => setPage(page + 1)}>Next</Button></div></div>}
    </CardBody></Card>
  </>
}
export default NotificationMonitor
