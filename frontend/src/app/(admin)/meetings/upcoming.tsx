import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, CardBody, Col, Row } from 'react-bootstrap'
import { Link } from 'react-router-dom'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'

type ProjectMeeting = {
  _id: string
  title: string
  startAt: string
  durationMinutes: number
  status: 'SCHEDULED' | 'RESCHEDULED'
  meetingType: 'online' | 'in-person'
  projectInfo: { _id: string; name: string; code: string }
}

export default function UpcomingProjectMeetings() {
  const token = useAuthStore((state) => state.token)
  const user = useAuthStore((state) => state.user)
  const [meetings, setMeetings] = useState<ProjectMeeting[]>([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const timezone = user?.timezone || 'UTC'

  useEffect(() => {
    if (!token) return
    let active = true
    setLoading(true)
    setError('')
    apiFetch<{ data: ProjectMeeting[]; meta: { total: number } }>(`/projects/meetings/upcoming?page=${page}`, { token })
      .then((result) => { if (active) { setMeetings(result.data); setTotal(result.meta.total) } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load upcoming meetings') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [token, page, refresh])

  return <>
    <PageMetaData title="My Meetings" />
    <PageBreadcrumb subName="Work" title="My Meetings" />
    <div className="d-flex align-items-center justify-content-between flex-wrap gap-3 mb-4">
      <div><h3 className="mb-1">Upcoming project meetings</h3><p className="text-muted mb-0">Meetings for projects you have access to.</p></div>
      <div className="d-flex gap-2">
        <Button variant="outline-secondary" onClick={() => setRefresh((value) => value + 1)} disabled={loading}>Refresh</Button>
        {user && !['admin', 'superadmin'].includes(user.role) && <Link to="/projects/meetings" className="btn btn-primary">Schedule meeting</Link>}
      </div>
    </div>
    {error ? <Alert variant="danger" role="alert">{error}</Alert> : loading ? <div className="text-center py-5" role="status"><Spinner className="spinner-border-sm me-2" tag="span" />Loading meetings...</div> : !meetings.length ? <Card className="border-0 shadow-sm"><CardBody className="text-center py-5"><IconifyIcon icon="bx:calendar" className="fs-1 text-muted mb-2" /><h5>{total ? 'No meetings on this page' : 'No upcoming project meetings'}</h5><p className="text-muted mb-0">{total ? 'Go to the previous page to see other meetings.' : 'Scheduled project meetings will appear here.'}</p></CardBody></Card> : <>
      <div className="d-flex flex-column gap-3">{meetings.map((meeting) => {
        const date = new Date(meeting.startAt)
        return <Card key={meeting._id} className="border-0 shadow-sm overflow-hidden"><CardBody className="p-0"><Row className="g-0 align-items-stretch">
          <Col sm={3} lg={2} className="bg-light d-flex align-items-center justify-content-center p-3 text-center border-end"><div><div className="text-uppercase text-primary fw-semibold fs-13">{date.toLocaleDateString(undefined, { month: 'short', timeZone: timezone })}</div><div className="display-6 fw-semibold lh-1">{date.toLocaleDateString(undefined, { day: '2-digit', timeZone: timezone })}</div><div className="text-muted fs-13 mt-2">{date.toLocaleDateString(undefined, { year: 'numeric', timeZone: timezone })}</div></div></Col>
          <Col sm={9} lg={7} className="p-3 p-lg-4"><div className="d-flex align-items-center flex-wrap gap-2 mb-2"><h5 className="mb-0">{meeting.title}</h5><Badge bg={meeting.status === 'RESCHEDULED' ? 'warning' : 'primary'}>{meeting.status === 'RESCHEDULED' ? 'Rescheduled' : 'Scheduled'}</Badge><Badge bg="light" text="dark">{meeting.meetingType === 'in-person' ? 'In person' : 'Online'}</Badge></div><div className="text-muted mb-2"><IconifyIcon icon="bx:folder" className="me-1" />{meeting.projectInfo.name} ({meeting.projectInfo.code})</div><div className="fs-13"><IconifyIcon icon="bx:time" className="me-1" />{date.toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: timezone })} · {meeting.durationMinutes} minutes <span className="text-muted">({timezone})</span></div></Col>
          <Col lg={3} className="p-3 p-lg-4 d-flex align-items-center justify-content-lg-end"><Link className="btn btn-sm btn-outline-primary" to={`/projects/${meeting.projectInfo._id}?meeting=${meeting._id}`}>View meeting</Link></Col>
        </Row></CardBody></Card>
      })}</div>
    </>}
    {!loading && !error && (page > 1 || total > 20) && <div className="d-flex justify-content-end align-items-center gap-2 mt-4"><Button size="sm" variant="outline-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span className="text-muted">Page {page} · {total} meetings</span><Button size="sm" variant="outline-secondary" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Next</Button></div>}
  </>
}
