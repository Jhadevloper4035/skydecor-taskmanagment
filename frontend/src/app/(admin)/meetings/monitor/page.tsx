import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, CardBody, Form, Table } from 'react-bootstrap'
import { Link } from 'react-router-dom'
import PageMetaData from '@/components/PageTitle'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import InfoTooltip from '@/components/InfoTooltip'
import Spinner from '@/components/Spinner'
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
    <Card><CardBody>
      <div className="d-flex align-items-center justify-content-between gap-3 flex-wrap mb-3">
        <h4 className="card-title mb-1">Meeting Monitor<InfoTooltip label="Meeting Monitor" text="View scheduled and past meetings across the organization." /></h4>
        <Badge bg="light" text="dark">{total} meetings</Badge>
      </div>
      <Form className="d-flex gap-2 flex-wrap" onSubmit={(event) => { event.preventDefault(); setPage(1); setAppliedFilters(filters) }}>
        <Form.Group style={{ flex: '1 1 240px', minWidth: 0 }} controlId="meeting-search"><Form.Label className="visually-hidden">Meeting title</Form.Label><div className="search-bar"><span><IconifyIcon icon="bx:search-alt" /></span><Form.Control type="search" value={filters.search} maxLength={100} onChange={(event) => setFilters({ ...filters, search: event.target.value })} placeholder="Search meeting title" /></div></Form.Group>
        <Form.Group style={{ flex: '1 1 220px', minWidth: 0 }} controlId="meeting-participant"><Form.Label className="visually-hidden">Participant or organizer</Form.Label><Form.Control type="search" value={filters.participant} maxLength={100} onChange={(event) => setFilters({ ...filters, participant: event.target.value })} placeholder="Participant or organizer" /></Form.Group>
        <Form.Group style={{ flex: '1 1 220px', minWidth: 0 }} controlId="meeting-project"><Form.Label className="visually-hidden">Project</Form.Label><Form.Control type="search" value={filters.project} maxLength={100} onChange={(event) => setFilters({ ...filters, project: event.target.value })} placeholder="Project name or code" /></Form.Group>
        <Form.Group style={{ flex: '1 1 190px', minWidth: 0 }} controlId="meeting-scope"><Form.Label className="visually-hidden">Meeting date</Form.Label><Form.Select value={filters.scope} onChange={(event) => setFilters({ ...filters, scope: event.target.value })}><option value="all">All dates</option><option value="upcoming">Upcoming</option><option value="past">Past</option></Form.Select></Form.Group>
        <Form.Group style={{ flex: '1 1 190px', minWidth: 0 }} controlId="meeting-status"><Form.Label className="visually-hidden">Status</Form.Label><Form.Select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}><option value="">All statuses</option><option value="SCHEDULED">Scheduled</option><option value="RESCHEDULED">Rescheduled</option><option value="COMPLETED">Completed</option><option value="CANCELLED">Cancelled</option></Form.Select></Form.Group>
        <Form.Group style={{ flex: '1 1 190px', minWidth: 0 }} controlId="meeting-type"><Form.Label className="visually-hidden">Meeting type</Form.Label><Form.Select value={filters.type} onChange={(event) => setFilters({ ...filters, type: event.target.value })}><option value="">All types</option><option value="online">Online</option><option value="in-person">In person</option><option value="phone">Phone</option></Form.Select></Form.Group>
        <Form.Group style={{ flex: '1 1 190px', minWidth: 0 }} controlId="meeting-kind"><Form.Label className="visually-hidden">Meeting category</Form.Label><Form.Select value={filters.kind} onChange={(event) => setFilters({ ...filters, kind: event.target.value })}><option value="">All categories</option><option value="project">Project</option><option value="personal">Personal</option></Form.Select></Form.Group>
        <Button type="submit">Apply filters</Button><Button type="button" variant="light" onClick={() => { const cleared = { scope: 'all', status: '', type: '', kind: '', search: '', participant: '', project: '' }; setFilters(cleared); setAppliedFilters(cleared); setPage(1) }}>Clear filters</Button>
      </Form>
      {error && <Alert className="mt-3 mb-0" variant="danger" role="alert">{error}</Alert>}
      {message && <Alert className="mt-3 mb-0" variant="success" role="status">{message}</Alert>}
    </CardBody>
      <div className="table-responsive table-centered">
        <Table hover className="mb-0 align-middle" style={{ minWidth: 950 }}><thead className="bg-light bg-opacity-50"><tr><th className="border-0 py-2">Meeting</th><th className="border-0 py-2">Schedule</th><th className="border-0 py-2">Organizer</th><th className="border-0 py-2">Participants</th><th className="border-0 py-2">Status</th><th className="border-0 py-2">Action</th></tr></thead>
          <tbody>{loading ? <tr><td colSpan={6} className="text-center py-5"><Spinner className="spinner-border-sm me-2" tag="span" />Loading meetings…</td></tr> : meetings.map((meeting) => {
            const participants = (meeting.attendees || []).filter(Boolean)
            const canRemind = ['SCHEDULED', 'RESCHEDULED'].includes(meeting.status) && new Date(meeting.startAt).getTime() > Date.now()
            return <tr key={meeting._id}>
              <td><strong>{meeting.title}</strong><div className="text-muted small">{meeting.project ? `${meeting.project.name} (${meeting.project.code})` : 'Personal meeting'}</div></td>
              <td>{new Date(meeting.startAt).toLocaleString(undefined, { timeZone: timezone })}<div className="text-muted small">{meeting.durationMinutes} min · {timezone}</div></td>
              <td>{meeting.organizer?.name || 'Unavailable'}</td>
              <td>{participants.map((person) => person.name).join(', ') || 'No additional participants'}</td>
              <td><Badge bg="secondary">{meeting.status}</Badge></td>
              <td><div className="d-flex flex-column align-items-start gap-2"><Link className="btn btn-sm btn-soft-primary" to={meeting.project ? `/projects/${meeting.project._id}?meeting=${meeting._id}` : `/meetings/${meeting._id}`}>View details</Link>{canRemind && <Button size="sm" variant="outline-secondary" disabled={Boolean(sending)} onClick={() => void sendReminder(meeting._id)}>{sending === meeting._id ? 'Queuing…' : 'Send reminder'}</Button>}</div></td>
            </tr>
          })}</tbody>
        </Table>
      </div>
      {!loading && !error && !meetings.length && <div className="p-3"><Alert variant="info" className="mb-0">No meetings found.</Alert></div>}
      {!loading && total > 0 && <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 p-3"><span>Page {page} of {Math.ceil(total / 20)} · {total} meetings</span><div className="d-flex gap-2"><Button size="sm" variant="outline-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" variant="outline-secondary" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Next</Button></div></div>}
    </Card>
  </>
}
