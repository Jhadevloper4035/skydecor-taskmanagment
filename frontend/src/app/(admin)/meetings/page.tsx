import { FormEvent, useEffect, useMemo, useState } from 'react'
import { Alert, Badge, Button, Card, CardBody, Col, Form, Modal, Row } from 'react-bootstrap'
import ReactSelect from 'react-select'
import { useNavigate, useParams } from 'react-router-dom'
import { toast } from 'react-toastify'

import DropzoneFormInput from '@/components/form/DropzoneFormInput'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import { apiFetch } from '@/helpers/api'
import { uploadMultipartFiles } from '@/helpers/upload'
import { useAuthStore } from '@/store/authStore'
import type { UploadFileType } from '@/types/component-props'
import type { UserType } from '@/types/auth'
import { formatFileSize } from '@/utils/other'

type MeetingUser = Pick<UserType, '_id' | 'name' | 'email' | 'role'>
type MeetingAttachment = { key: string; url?: string; originalName?: string; size?: number; attachmentToken?: string }
type MeetingNote = { _id: string; text: string; attachments?: MeetingAttachment[]; createdAt?: string; createdBy?: MeetingUser }
type MeetingHistory = { _id: string; action: string; details?: string; createdAt?: string; actor?: MeetingUser }
type Meeting = {
  _id: string
  title: string
  agenda?: string
  meetingType: 'phone' | 'online' | 'in-person'
  location?: string
  externalAttendee?: string
  organizer: MeetingUser
  attendees: MeetingUser[]
  startAt: string
  durationMinutes: number
  status: 'SCHEDULED' | 'RESCHEDULED' | 'COMPLETED' | 'CANCELLED'
  notes: MeetingNote[]
  history: MeetingHistory[]
}

type Option = { value: string; label: string }

const localDateTime = (date = new Date(Date.now() + 60 * 60 * 1000)) => {
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

const emptyForm = () => ({
  title: '',
  startAt: localDateTime(),
  durationMinutes: '30',
  meetingType: 'in-person',
  location: '',
  externalAttendee: '',
  attendees: [] as string[],
  agenda: '',
})

const statusVariant = (status: Meeting['status']) => ({ SCHEDULED: 'primary', RESCHEDULED: 'warning', COMPLETED: 'success', CANCELLED: 'secondary' }[status] || 'secondary')
const attachmentName = (file: MeetingAttachment) => file.originalName || file.key

const MeetingTimeline = ({ meeting }: { meeting: Meeting }) => {
  const events = [
    ...meeting.history.map((item) => ({ id: item._id, title: item.action, details: item.details, actor: item.actor, attachments: [] as MeetingAttachment[], createdAt: item.createdAt })),
    ...meeting.notes.map((item) => ({ id: item._id, title: 'Meeting note', details: item.text, actor: item.createdBy, attachments: item.attachments || [], createdAt: item.createdAt })),
  ].sort((left, right) => new Date(right.createdAt || 0).getTime() - new Date(left.createdAt || 0).getTime())

  return <Card className="border-0 shadow-sm mt-3"><CardBody><h4 className="card-title mb-3">Meeting timeline</h4>{events.length ? <div className="position-relative border-start ps-3">{events.map((event) => <div className="position-relative pb-4" key={event.id}><span className="position-absolute bg-primary rounded-circle" style={{ width: 10, height: 10, left: -21, top: 6 }} /><div className="d-flex justify-content-between gap-2 flex-wrap"><strong>{event.title}</strong><span className="text-muted fs-13">{event.createdAt ? new Date(event.createdAt).toLocaleString() : ''}</span></div>{event.actor && <div className="text-muted fs-13 mb-1">{event.actor.name} · {event.actor.role}</div>}{event.details && <div className="mb-2">{event.details}</div>}{event.attachments.map((file) => file.url ? <a className="btn btn-sm btn-outline-primary me-2 mb-2" href={file.url} target="_blank" rel="noreferrer" key={file.key}>Download {attachmentName(file)}{file.size ? ` · ${formatFileSize(file.size)}` : ''}</a> : <span className="text-muted me-2" key={file.key}>{attachmentName(file)}</span>)}</div>)}</div> : <Alert variant="info" className="mb-0">No meeting activity yet.</Alert>}</CardBody></Card>
}

const MyMeetings = () => {
  const token = useAuthStore((state) => state.token)
  const currentUser = useAuthStore((state) => state.user)
  const { meetingId } = useParams()
  const navigate = useNavigate()
  const meetingsPath = '/meetings'
  const workspaceTitle = 'My Meetings'
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [participants, setParticipants] = useState<MeetingUser[]>([])
  const [form, setForm] = useState(emptyForm)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [showSchedule, setShowSchedule] = useState(false)
  const [actionStartAt, setActionStartAt] = useState(localDateTime())
  const [actionDuration, setActionDuration] = useState('30')
  const [detailAttendees, setDetailAttendees] = useState<string[]>([])
  const [detailNote, setDetailNote] = useState('')
  const [detailAttachments, setDetailAttachments] = useState<MeetingAttachment[]>([])
  const [uploadingNote, setUploadingNote] = useState(false)
  const [uploadNoteProgress, setUploadNoteProgress] = useState(0)
  const [rescheduleNote, setRescheduleNote] = useState('')
  const [detailForm, setDetailForm] = useState({ title: '', agenda: '', meetingType: 'in-person', location: '', externalAttendee: '' })
  const [statusFilter, setStatusFilter] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [search, setSearch] = useState('')

  const load = async () => {
    if (!token) return
    setLoading(true)
    setError('')
    try {
      const [meetingResponse, participantResponse] = await Promise.all([
        meetingId
          ? apiFetch<{ data: Meeting }>(`/meetings/${meetingId}`, { token }).then((response) => ({ data: [response.data] }))
          : apiFetch<{ data: Meeting[] }>('/meetings', { token }),
        apiFetch<{ data: MeetingUser[] }>('/meetings/participants', { token }),
      ])
      setMeetings(meetingResponse.data)
      setParticipants(participantResponse.data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load meetings')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [meetingId, token])

  const participantOptions: Option[] = useMemo(
    () => participants.map((person) => ({ value: person._id, label: `${person.name} (${person.role})` })),
    [participants],
  )
  const upcoming = meetings.filter((meeting) => ['SCHEDULED', 'RESCHEDULED'].includes(meeting.status) && new Date(meeting.startAt) >= new Date()).length
  const completed = meetings.filter((meeting) => meeting.status === 'COMPLETED').length
  const filteredMeetings = useMemo(() => meetings.filter((meeting) => {
    if (meetingId && meeting._id !== meetingId) return false
    const query = search.trim().toLowerCase()
    if (query && ![meeting.title, meeting.externalAttendee, meeting.organizer?.name, ...meeting.attendees.map((attendee) => attendee.name)].some((value) => value?.toLowerCase().includes(query))) return false
    if (statusFilter && meeting.status !== statusFilter) return false
    const meetingDate = new Date(meeting.startAt)
    const today = new Date()
    if (dateFilter === 'upcoming' && (meetingDate < today || !['SCHEDULED', 'RESCHEDULED'].includes(meeting.status))) return false
    if (dateFilter === 'today' && meetingDate.toDateString() !== today.toDateString()) return false
    if (dateFilter === 'past' && meetingDate >= today) return false
    return true
  }), [dateFilter, meetingId, meetings, search, statusFilter])
  const detailMeeting = meetingId ? meetings.find((meeting) => meeting._id === meetingId) : null

  useEffect(() => {
    if (!detailMeeting) return
    setDetailAttendees(detailMeeting.attendees.map((attendee) => attendee._id))
    setActionStartAt(localDateTime(new Date(detailMeeting.startAt)))
    setActionDuration(String(detailMeeting.durationMinutes))
    setDetailNote('')
    setDetailAttachments([])
    setUploadNoteProgress(0)
    setRescheduleNote('')
    setDetailForm({
      title: detailMeeting.title,
      agenda: detailMeeting.agenda || '',
      meetingType: detailMeeting.meetingType,
      location: detailMeeting.location || '',
      externalAttendee: detailMeeting.externalAttendee || '',
    })
  }, [detailMeeting?._id])

  const schedule = async (event: FormEvent) => {
    event.preventDefault()
    if (!token) return
    setSaving(true)
    setError('')
    try {
      await apiFetch('/meetings', {
        method: 'POST', token,
        body: JSON.stringify({ ...form, startAt: new Date(form.startAt).toISOString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      })
      toast.success('Meeting scheduled. Invitees will receive a notification.')
      setForm(emptyForm())
      setShowSchedule(false)
      await load()
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to schedule meeting'
      setError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  const saveAttendees = async (event: FormEvent) => {
    event.preventDefault()
    if (!token || !detailMeeting) return
    setSaving(true)
    try {
      await apiFetch(`/meetings/${detailMeeting._id}`, { method: 'PATCH', token, body: JSON.stringify({ attendees: detailAttendees }) })
      toast.success('Team members updated. Everyone affected has been notified.')
      await load()
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to update team members'
      setError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  const saveMeetingDetails = async (event: FormEvent) => {
    event.preventDefault()
    if (!token || !detailMeeting) return
    setSaving(true)
    try {
      await apiFetch(`/meetings/${detailMeeting._id}`, { method: 'PATCH', token, body: JSON.stringify(detailForm) })
      toast.success('Meeting details saved. Attendees have been notified.')
      await load()
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to save meeting details'
      setError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  const addDetailNote = async (event: FormEvent) => {
    event.preventDefault()
    if (!token || !detailMeeting || !detailNote.trim() || uploadingNote) return
    setSaving(true)
    try {
      await apiFetch(`/meetings/${detailMeeting._id}/notes`, { method: 'POST', token, body: JSON.stringify({ text: detailNote, attachments: detailAttachments }) })
      setDetailNote('')
      setDetailAttachments([])
      setUploadNoteProgress(0)
      toast.success('Meeting note added to the timeline.')
      await load()
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to add meeting note'
      setError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  const uploadNoteFiles = async (files: UploadFileType[]) => {
    if (!token || !files.length) return
    if (detailAttachments.length + files.length > 5) {
      setError('A meeting note can have up to 5 attachments.')
      return
    }
    setUploadingNote(true)
    setUploadNoteProgress(0)
    setError('')
    try {
      const attachments = await uploadMultipartFiles<MeetingAttachment>(files, token, setUploadNoteProgress)
      setDetailAttachments((current) => [...current, ...attachments])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to upload note attachments')
    } finally {
      setUploadingNote(false)
    }
  }

  const rescheduleFromDetail = async (event: FormEvent) => {
    event.preventDefault()
    if (!token || !detailMeeting) return
    setSaving(true)
    try {
      await apiFetch(`/meetings/${detailMeeting._id}/reschedule`, {
        method: 'POST',
        token,
        body: JSON.stringify({ startAt: new Date(actionStartAt).toISOString(), durationMinutes: actionDuration, note: rescheduleNote }),
      })
      setRescheduleNote('')
      toast.success('Meeting rescheduled. Attendees have been notified.')
      await load()
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to reschedule meeting'
      setError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  if (meetingId) {
    const canManageDetail = detailMeeting?.organizer?._id === currentUser?._id
    const detailIsActive = detailMeeting && ['SCHEDULED', 'RESCHEDULED'].includes(detailMeeting.status)

    return <>
      <PageBreadcrumb subName="Work" title={`${workspaceTitle} Details`} />
      <PageMetaData title={`${workspaceTitle} Details`} />
      <Card className="border-0 shadow-sm mb-3"><CardBody className="d-flex align-items-center justify-content-between flex-wrap gap-3"><div><div className="text-primary text-uppercase fw-semibold fs-13 mb-1">Meeting workspace</div><h3 className="mb-1">{workspaceTitle} Details</h3><div className="text-muted">Manage the schedule, team members, and meeting notes in one place.</div></div><div className="d-flex gap-2"><Button size="sm" variant="outline-secondary" onClick={() => navigate(meetingsPath)}>Back to {workspaceTitle}</Button><Button size="sm" variant="outline-secondary" onClick={load} disabled={loading}>Refresh</Button></div></CardBody></Card>
      {error && <Alert variant="danger">{error}</Alert>}
      {loading ? <div className="py-4 text-center"><Spinner className="spinner-border-sm me-2" tag="span" />Loading meeting...</div> : !detailMeeting ? <Alert variant="warning">This meeting is not available.</Alert> : <>
        <Row className="g-3">
          <Col xl={7}>
              <Card className="border-0 shadow-sm"><CardBody><div className="d-flex flex-wrap align-items-center gap-2 mb-3"><h4 className="mb-0">{detailMeeting.title}</h4><Badge bg={statusVariant(detailMeeting.status)}>{detailMeeting.status}</Badge><Badge bg="light" text="dark">{detailMeeting.meetingType.replace('-', ' ')}</Badge></div><div className="text-muted mb-3">{new Date(detailMeeting.startAt).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })} · {detailMeeting.durationMinutes} min</div><div className="mb-2"><span className="fw-semibold">Organizer:</span> {detailMeeting.organizer.name}</div>{canManageDetail && detailIsActive ? <Form id="meeting-details-form" onSubmit={saveMeetingDetails} className="border-top mt-3 pt-3"><div className="fw-semibold mb-3">Meeting details</div><Row className="g-3"><Form.Group as={Col} xs={12}><Form.Label>Meeting title</Form.Label><Form.Control required value={detailForm.title} onChange={(event) => setDetailForm({ ...detailForm, title: event.target.value })} /></Form.Group><Form.Group as={Col} md={4}><Form.Label>Type</Form.Label><Form.Select value={detailForm.meetingType} onChange={(event) => setDetailForm({ ...detailForm, meetingType: event.target.value })}><option value="in-person">In person</option><option value="online">Online</option><option value="phone">Phone</option></Form.Select></Form.Group><Form.Group as={Col} md={4}><Form.Label>Contact</Form.Label><Form.Control value={detailForm.externalAttendee} onChange={(event) => setDetailForm({ ...detailForm, externalAttendee: event.target.value })} /></Form.Group><Form.Group as={Col} md={4}><Form.Label>Location or link</Form.Label><Form.Control value={detailForm.location} onChange={(event) => setDetailForm({ ...detailForm, location: event.target.value })} /></Form.Group><Form.Group as={Col} xs={12}><Form.Label>Agenda</Form.Label><Form.Control as="textarea" rows={3} value={detailForm.agenda} onChange={(event) => setDetailForm({ ...detailForm, agenda: event.target.value })} /></Form.Group></Row></Form> : <>{detailMeeting.externalAttendee && <div className="mb-2"><span className="fw-semibold">Contact:</span> {detailMeeting.externalAttendee}</div>}{detailMeeting.location && <div className="mb-3"><span className="fw-semibold">Location:</span> {detailMeeting.location}</div>}{detailMeeting.agenda && <div className="rounded bg-light p-3 mb-4"><div className="fw-semibold fs-13 mb-1">Agenda</div>{detailMeeting.agenda}</div>}</>}
              <Form onSubmit={saveAttendees} className="border-top pt-3"><div className="d-flex align-items-center justify-content-between mb-2"><div className="fw-semibold">Team members</div>{canManageDetail && detailIsActive && <Button size="sm" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save members'}</Button>}</div>{canManageDetail && detailIsActive ? <ReactSelect isMulti classNamePrefix="react-select" options={participantOptions} value={participantOptions.filter((option) => detailAttendees.includes(option.value))} onChange={(options) => setDetailAttendees(options.map((option) => option.value))} placeholder="Add or remove team members" /> : <div className="text-muted fs-13">{detailMeeting.attendees.length ? detailMeeting.attendees.map((person) => person.name).join(', ') : 'No team members invited.'}</div>}{!canManageDetail && <div className="text-muted fs-13 mt-2">Only {detailMeeting.organizer.name} can change attendees.</div>}</Form>{canManageDetail && detailIsActive && <div className="mt-3"><Button type="submit" form="meeting-details-form" disabled={saving}>{saving ? 'Saving...' : 'Save meeting details'}</Button></div>}
            </CardBody></Card>
          </Col>
          <Col xl={5}>
            <div className="d-flex flex-column gap-3">
              <Card className="border-0 shadow-sm"><CardBody><div className="fw-semibold mb-3">Reschedule meeting</div>{canManageDetail && detailIsActive ? <Form onSubmit={rescheduleFromDetail}><Row className="g-3 align-items-end"><Form.Group as={Col} xs={12}><Form.Label>New date and time</Form.Label><Form.Control required type="datetime-local" min={localDateTime()} value={actionStartAt} onChange={(event) => setActionStartAt(event.target.value)} /></Form.Group><Form.Group as={Col} md={4}><Form.Label>Duration</Form.Label><Form.Select value={actionDuration} onChange={(event) => setActionDuration(event.target.value)}><option value="30">30 min</option><option value="45">45 min</option><option value="60">1 hour</option><option value="90">90 min</option></Form.Select></Form.Group><Form.Group as={Col} xs={12}><Form.Label>Reschedule note</Form.Label><Form.Control required as="textarea" rows={2} value={rescheduleNote} onChange={(event) => setRescheduleNote(event.target.value)} placeholder="Explain why this meeting is being rescheduled" /></Form.Group><Col xs="auto"><Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Reschedule'}</Button></Col></Row></Form> : <div className="text-muted">Only the organizer can reschedule an active meeting.</div>}</CardBody></Card>
              <Card className="border-0 shadow-sm"><CardBody><div className="fw-semibold mb-3">Add meeting note</div><Form onSubmit={addDetailNote}><Form.Control required as="textarea" rows={3} value={detailNote} onChange={(event) => setDetailNote(event.target.value)} placeholder="Add a meeting note" /><div className="mt-3"><DropzoneFormInput label="Attachments (optional)" labelClassName="form-label" text="Attach files" helpText={<span className="text-muted fs-13">PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, CSV, TXT, JPG/JPEG, PNG, WebP. Up to 5 files, 10 MB each.</span>} showPreview={false} onFileUpload={uploadNoteFiles} />{uploadingNote && <div className="text-muted fs-13 mt-2"><Spinner className="spinner-border-sm me-2" tag="span" />Uploading {uploadNoteProgress}%</div>}{detailAttachments.map((file) => <div className="d-flex justify-content-between align-items-center border rounded p-2 mt-2 fs-13" key={file.key}><span className="text-truncate">{attachmentName(file)}</span><Button type="button" size="sm" variant="link" className="text-danger" onClick={() => setDetailAttachments((current) => current.filter((attachment) => attachment.key !== file.key))}>Remove</Button></div>)}</div><Button className="mt-3" size="sm" type="submit" disabled={saving || uploadingNote}>{uploadingNote ? 'Uploading...' : saving ? 'Saving...' : 'Add note'}</Button></Form></CardBody></Card>
            </div>
          </Col>
        </Row>
        <MeetingTimeline meeting={detailMeeting} />
      </>}
    </>
  }

  return (
    <>
      <PageBreadcrumb subName="Work" title={meetingId ? `${workspaceTitle} Details` : workspaceTitle} />
      <PageMetaData title={meetingId ? `${workspaceTitle} Details` : workspaceTitle} />
      {!meetingId && <Row className="g-3 mb-3">
        <Col md={4}><Card className="mb-0"><CardBody><div className="text-muted fs-13">Upcoming meetings</div><h3 className="mb-0 mt-1">{upcoming}</h3></CardBody></Card></Col>
        <Col md={4}><Card className="mb-0"><CardBody><div className="text-muted fs-13">Completed meetings</div><h3 className="mb-0 mt-1">{completed}</h3></CardBody></Card></Col>
        <Col md={4}><Card className="mb-0"><CardBody><div className="text-muted fs-13">Reminder</div><div className="fw-semibold mt-1">In-app alert 1 hour before</div></CardBody></Card></Col>
      </Row>}

      <Card className="border-0 shadow-sm">
        <CardBody>
          <div className="d-flex align-items-center justify-content-between flex-wrap gap-3 mb-4"><div><div className="text-primary text-uppercase fw-semibold fs-13 mb-1">Meeting workspace</div><h3 className="mb-1">{meetingId ? `${workspaceTitle} Details` : workspaceTitle}</h3><div className="text-muted">{meetingId ? 'Review the schedule, attendees, notes, and actions for this meeting.' : 'Your internal and personal meetings.'}</div></div><div className="d-flex gap-2">{meetingId ? <Button size="sm" variant="outline-secondary" onClick={() => navigate(meetingsPath)}>Back to {workspaceTitle}</Button> : <Button onClick={() => { setError(''); setForm(emptyForm()); setShowSchedule(true) }}>Schedule Meeting</Button>}<Button size="sm" variant="outline-secondary" onClick={load} disabled={loading}>Refresh</Button></div></div>
          {error && <Alert variant="danger">{error}</Alert>}
          {!meetingId && <Row className="g-2 bg-light rounded-3 p-3 mb-4">
            <Form.Group as={Col} lg={5}><Form.Label className="fs-13">Find a meeting</Form.Label><Form.Control value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by meeting, contact, organizer, or attendee" /></Form.Group>
            <Form.Group as={Col} sm={6} lg={3}><Form.Label className="fs-13">Meeting date</Form.Label><Form.Select value={dateFilter} onChange={(event) => setDateFilter(event.target.value)}><option value="">All dates</option><option value="today">Today</option><option value="upcoming">Upcoming</option><option value="past">Past meetings</option></Form.Select></Form.Group>
            <Form.Group as={Col} sm={6} lg={4}><Form.Label className="fs-13">Meeting status</Form.Label><Form.Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option><option value="SCHEDULED">Scheduled</option><option value="RESCHEDULED">Rescheduled</option><option value="COMPLETED">Completed</option><option value="CANCELLED">Cancelled</option></Form.Select></Form.Group>
          </Row>}
          {loading ? <div className="py-4 text-center"><Spinner className="spinner-border-sm me-2" tag="span" />Loading meetings...</div> : !filteredMeetings.length ? <Alert variant="info" className="mb-0">{meetings.length ? 'No meetings match these filters.' : 'No meetings yet. Schedule your first meeting above.'}</Alert> : (
            <div className="d-flex flex-column gap-3">
              {filteredMeetings.map((meeting) => {
                const startsAt = new Date(meeting.startAt)
                return <Card key={meeting._id} className="border-0 shadow-sm overflow-hidden">
                  <CardBody className="p-0">
                    <Row className="g-0 align-items-stretch">
                      <Col lg={2} className="bg-light d-flex align-items-center justify-content-center p-3 text-center border-end">
                        <div><div className="text-uppercase text-primary fw-semibold fs-13">{startsAt.toLocaleDateString(undefined, { month: 'short' })}</div><div className="display-6 fw-semibold lh-1">{startsAt.toLocaleDateString(undefined, { day: '2-digit' })}</div><div className="text-muted fs-13 mt-2">{startsAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</div></div>
                      </Col>
                      <Col lg={7} className="p-3 p-lg-4">
                        <div className="d-flex flex-wrap align-items-center gap-2 mb-2"><h5 className="mb-0">{meeting.title}</h5><Badge bg={statusVariant(meeting.status)}>{meeting.status}</Badge><Badge bg="light" text="dark">{meeting.meetingType.replace('-', ' ')}</Badge></div>
                        <div className="text-muted mb-2">{meeting.durationMinutes} min · {meeting.externalAttendee || 'Internal meeting'}{meeting.location ? ` · ${meeting.location}` : ''}</div>
                        <div className="fs-13 mb-2">Organizer: <span className="fw-semibold">{meeting.organizer?.name}</span>{meeting.attendees?.length ? ` · Attendees: ${meeting.attendees.map((person) => person.name).join(', ')}` : ''}</div>
                        {meeting.agenda && <div className="border-start border-primary border-3 ps-2 text-muted fs-13">{meeting.agenda}</div>}
                        {meeting.notes?.length > 0 && <div className="mt-3 rounded bg-light p-2 fs-13"><span className="fw-semibold">Latest note:</span> {meeting.notes[meeting.notes.length - 1].text}</div>}
                      </Col>
                      <Col lg={3} className="p-3 p-lg-4 border-start d-flex flex-column align-items-lg-end justify-content-between gap-3">
                        <div className="text-lg-end"><div className="text-muted fs-13">Created by {meeting.organizer?.name}</div><div className="fw-semibold mt-1">{startsAt.toLocaleDateString(undefined, { weekday: 'long' })}</div></div>
                        <Button size="sm" variant="outline-primary" onClick={() => navigate(`${meetingsPath}/${meeting._id}`)}>View details</Button>
                      </Col>
                    </Row>
                  </CardBody>
                </Card>
              })}
            </div>
          )}
        </CardBody>
      </Card>

      <Modal show={showSchedule} onHide={() => !saving && setShowSchedule(false)} centered size="lg">
        <Form onSubmit={schedule}>
          <Modal.Header closeButton><Modal.Title>Schedule a meeting</Modal.Title></Modal.Header>
          <Modal.Body>
            <div className="text-muted mb-3">Plan an internal or customer meeting with your team.</div>
            {error && <Alert variant="danger">{error}</Alert>}
            <Row className="g-3">
              <Form.Group as={Col} md={6}><Form.Label>Meeting title</Form.Label><Form.Control required autoFocus value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="e.g. Dealer laminate selection review" /></Form.Group>
              <Form.Group as={Col} md={6}><Form.Label>Date and time</Form.Label><Form.Control required type="datetime-local" min={localDateTime()} value={form.startAt} onChange={(event) => setForm({ ...form, startAt: event.target.value })} /></Form.Group>
              <Form.Group as={Col} md={4}><Form.Label>Duration</Form.Label><Form.Select value={form.durationMinutes} onChange={(event) => setForm({ ...form, durationMinutes: event.target.value })}><option value="30">30 min</option><option value="45">45 min</option><option value="60">1 hour</option><option value="90">90 min</option></Form.Select></Form.Group>
              <Form.Group as={Col} md={4}><Form.Label>Type</Form.Label><Form.Select value={form.meetingType} onChange={(event) => setForm({ ...form, meetingType: event.target.value })}><option value="in-person">In person</option><option value="online">Online</option><option value="phone">Phone</option></Form.Select></Form.Group>
              <Form.Group as={Col} md={4}><Form.Label>Customer / dealer / contact</Form.Label><Form.Control value={form.externalAttendee} onChange={(event) => setForm({ ...form, externalAttendee: event.target.value })} placeholder="Name or company" /></Form.Group>
              <Form.Group as={Col} md={6}><Form.Label>Invite team members</Form.Label><ReactSelect isMulti classNamePrefix="react-select" options={participantOptions} value={participantOptions.filter((option) => form.attendees.includes(option.value))} onChange={(options) => setForm({ ...form, attendees: options.map((option) => option.value) })} placeholder={participantOptions.length ? 'Select your team' : 'Personal or customer meeting'} /></Form.Group>
              <Form.Group as={Col} md={6}><Form.Label>Location or meeting link</Form.Label><Form.Control value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} placeholder="Showroom, office, or video link" /></Form.Group>
              <Form.Group as={Col} xs={12}><Form.Label>Agenda / notes before the meeting</Form.Label><Form.Control as="textarea" rows={3} value={form.agenda} onChange={(event) => setForm({ ...form, agenda: event.target.value })} placeholder="What should be discussed or decided?" /></Form.Group>
            </Row>
          </Modal.Body>
          <Modal.Footer><Button variant="light" onClick={() => setShowSchedule(false)} disabled={saving}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? 'Scheduling...' : 'Schedule Meeting'}</Button></Modal.Footer>
        </Form>
      </Modal>
    </>
  )
}

export default MyMeetings
