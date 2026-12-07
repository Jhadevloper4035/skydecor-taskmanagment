import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, CardBody, Form, Table } from 'react-bootstrap'
import { Link } from 'react-router-dom'
import PageMetaData from '@/components/PageTitle'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'

type Person = { _id: string; name: string; role: string }
type Meeting = {
  _id: string
  title: string
  startAt: string
  durationMinutes: number
  status: string
  meetingType: string
  organizer?: Person
  attendees: Person[]
  project?: { _id: string; name: string; code: string } | null
}

export default function MeetingMonitor() {
  const token = useAuthStore((state) => state.token)
  const timezone = useAuthStore((state) => state.user?.timezone || 'UTC')
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [filters, setFilters] = useState({ scope: 'all', status: '', type: '', kind: '', search: '', participant: '', project: '' })
  const [appliedFilters, setAppliedFilters] = useState(filters)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!token) return
    let active = true
    setLoading(true)
    setError('')
    const query = new URLSearchParams({ page: String(page), ...appliedFilters })
    apiFetch<{ data: Meeting[]; meta: { total: number } }>(`/meetings/monitor?${query}`, { token })
      .then((result) => { if (active) { setMeetings(result.data); setTotal(result.meta.total) } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load meetings') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [token, page, appliedFilters])

  const sendReminder = async (meetingId: string) => {
    if (!token) return
    setSending(meetingId)
    setError('')
    setMessage('')
    try {
      await apiFetch(`/meetings/${meetingId}/reminder`, { method: 'POST', token })
      setMessage('Reminder queued for meeting participants. Email delivery depends on email configuration.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to queue reminder')
    } finally { setSending('') }
  }

  return <>
    <PageMetaData title="Meeting Monitor" />
    <PageBreadcrumb subName="Meetings" title="Meeting Monitor" />
    <Card className="border-0 shadow-sm"><CardBody>
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-3">
        <div><h4 className="mb-1">Meeting Monitor</h4><p className="text-muted mb-0">View scheduled and past meetings across the organization.</p></div>

      </div>
      <Form className="row g-2 mb-3" onSubmit={(event) => { event.preventDefault(); setPage(1); setAppliedFilters(filters) }}>
        <Form.Group className="col-12 col-md-4 col-xl-3" controlId="meeting-search"><Form.Label>Meeting title</Form.Label><Form.Control value={filters.search} maxLength={100} onChange={(event) => setFilters({ ...filters, search: event.target.value })} placeholder="Search title" /></Form.Group>
        <Form.Group className="col-12 col-md-4 col-xl-3" controlId="meeting-participant"><Form.Label>Participant or organizer</Form.Label><Form.Control value={filters.participant} maxLength={100} onChange={(event) => setFilters({ ...filters, participant: event.target.value })} placeholder="Search name" /></Form.Group>
        <Form.Group className="col-12 col-md-4 col-xl-3" controlId="meeting-project"><Form.Label>Project</Form.Label><Form.Control value={filters.project} maxLength={100} onChange={(event) => setFilters({ ...filters, project: event.target.value })} placeholder="Search name or code" /></Form.Group>
        <Form.Group className="col-6 col-md-3 col-xl-2" controlId="meeting-scope"><Form.Label>Meeting date</Form.Label><Form.Select value={filters.scope} onChange={(event) => setFilters({ ...filters, scope: event.target.value })}><option value="all">All dates</option><option value="upcoming">Upcoming</option><option value="past">Past</option></Form.Select></Form.Group>
        <Form.Group className="col-6 col-md-3 col-xl-2" controlId="meeting-status"><Form.Label>Status</Form.Label><Form.Select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}><option value="">All statuses</option><option value="SCHEDULED">Scheduled</option><option value="RESCHEDULED">Rescheduled</option><option value="COMPLETED">Completed</option><option value="CANCELLED">Cancelled</option></Form.Select></Form.Group>
        <Form.Group className="col-6 col-md-3 col-xl-2" controlId="meeting-type"><Form.Label>Meeting type</Form.Label><Form.Select value={filters.type} onChange={(event) => setFilters({ ...filters, type: event.target.value })}><option value="">All types</option><option value="online">Online</option><option value="in-person">In person</option><option value="phone">Phone</option></Form.Select></Form.Group>
        <Form.Group className="col-6 col-md-3 col-xl-2" controlId="meeting-kind"><Form.Label>Meeting category</Form.Label><Form.Select value={filters.kind} onChange={(event) => setFilters({ ...filters, kind: event.target.value })}><option value="">All categories</option><option value="project">Project</option><option value="personal">Personal</option></Form.Select></Form.Group>
        <div className="col-12 d-flex gap-2"><Button type="submit" size="sm">Apply filters</Button><Button type="button" size="sm" variant="outline-secondary" onClick={() => { const cleared = { scope: 'all', status: '', type: '', kind: '', search: '', participant: '', project: '' }; setFilters(cleared); setAppliedFilters(cleared); setPage(1) }}>Clear filters</Button></div>
      </Form>
      {error && <Alert variant="danger" role="alert">{error}</Alert>}
      {message && <Alert variant="success" role="status">{message}</Alert>}
      {loading ? <p role="status">Loading meetings…</p> : !meetings.length ? <Alert variant="info">No meetings found.</Alert> : <div className="table-responsive">
        <Table hover className="align-middle"><thead><tr><th>Meeting</th><th>Schedule</th><th>Organizer</th><th>Participants</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>{meetings.map((meeting) => {
            const participants = (meeting.attendees || []).filter(Boolean)
            const canRemind = ['SCHEDULED', 'RESCHEDULED'].includes(meeting.status) && new Date(meeting.startAt).getTime() > Date.now()
            return <tr key={meeting._id}>
              <td><strong>{meeting.title}</strong><div className="text-muted small">{meeting.project ? `${meeting.project.name} (${meeting.project.code})` : 'Personal meeting'}</div></td>
              <td>{new Date(meeting.startAt).toLocaleString(undefined, { timeZone: timezone })}<div className="text-muted small">{meeting.durationMinutes} min · {timezone}</div></td>
              <td>{meeting.organizer?.name || 'Unavailable'}</td>
              <td>{participants.map((person) => person.name).join(', ') || 'No additional participants'}</td>
              <td><Badge bg="secondary">{meeting.status}</Badge></td>
              <td><div className="d-flex flex-column align-items-start gap-2"><Link className="btn btn-sm btn-outline-primary" to={meeting.project ? `/projects/${meeting.project._id}?meeting=${meeting._id}` : `/meetings/${meeting._id}`}>View details</Link>{canRemind && <Button size="sm" variant="outline-secondary" disabled={Boolean(sending)} onClick={() => void sendReminder(meeting._id)}>{sending === meeting._id ? 'Queuing…' : 'Send reminder'}</Button>}</div></td>
            </tr>
          })}</tbody>
        </Table>
      </div>}
      <div className="d-flex gap-2 align-items-center mt-3"><Button size="sm" variant="outline-secondary" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page} · {total} meetings</span><Button size="sm" variant="outline-secondary" disabled={loading || page * 20 >= total} onClick={() => setPage(page + 1)}>Next</Button></div>
    </CardBody></Card>
  </>
}
