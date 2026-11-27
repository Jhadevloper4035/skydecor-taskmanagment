import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, Modal, Row, Table } from 'react-bootstrap'
import { apiFetch } from '@/helpers/api'

type ProjectMeeting = { _id: string; title: string; startAt: string; durationMinutes: number; status: string; meetingType: 'online' | 'in-person'; organizer?: { _id: string; name: string }; agenda?: string; location?: string; minutes?: { _id: string; text: string; createdAt: string; createdBy?: { name: string } }[] }

export default function ProjectMeetings({ projectId, token, userId, ownerId, canWrite, initialMeetingId }: { projectId: string; token?: string; userId?: string; ownerId?: string; canWrite: boolean; initialMeetingId?: string }) {
  const [items, setItems] = useState<ProjectMeeting[]>([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [detail, setDetail] = useState<ProjectMeeting>()
  const [showCreate, setShowCreate] = useState(false)
  const [meetingType, setMeetingType] = useState<'online' | 'in-person'>('online')
  const [minutes, setMinutes] = useState('')
  const [rescheduling, setRescheduling] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const base = `/projects/${encodeURIComponent(projectId)}/meetings`
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const result = await apiFetch<{ data: ProjectMeeting[]; meta: { total: number } }>(`${base}?page=${page}`, { token })
      setItems(result.data); setTotal(result.meta.total)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to load project meetings') }
    finally { setLoading(false) }
  }, [base, page, token])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (!initialMeetingId) return
    apiFetch<{ data: ProjectMeeting }>(`${base}/${encodeURIComponent(initialMeetingId)}`, { token })
      .then((result) => setDetail(result.data))
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load meeting'))
  }, [base, initialMeetingId, token])

  const open = async (id: string) => {
    setError(''); setRescheduling(false)
    try { const result = await apiFetch<{ data: ProjectMeeting }>(`${base}/${id}`, { token }); setDetail(result.data); setMinutes('') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to load meeting') }
  }
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setSaving(true); setError(''); setMessage('')
    try {
      await apiFetch(base, { method: 'POST', token, body: JSON.stringify({ title: data.get('title'), agenda: data.get('agenda'), startAt: new Date(String(data.get('startAt'))).toISOString(), durationMinutes: Number(data.get('durationMinutes')), meetingType, location: data.get('location') }) })
      setShowCreate(false); setMessage('Meeting saved. Invitations will be processed; email requires configured SMTP.')
      if (page === 1) await load()
      else setPage(1)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to schedule meeting') }
    finally { setSaving(false) }
  }
  const complete = async () => {
    if (!detail) return
    setSaving(true); setError('')
    try { await apiFetch(`${base}/${detail._id}/complete`, { method: 'POST', token }); await open(detail._id); await load() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to complete meeting') }
    finally { setSaving(false) }
  }
  const changeSchedule = async (action: 'cancel' | 'reschedule', values: Record<string, unknown> = {}) => {
    if (!detail) return
    if (action === 'cancel' && !window.confirm('Cancel this project meeting? Project members will be notified.')) return
    setSaving(true); setError('')
    try {
      await apiFetch(`${base}/${detail._id}/${action}`, { method: 'POST', token, body: JSON.stringify(values) })
      setRescheduling(false); await open(detail._id); await load()
      setMessage(action === 'cancel' ? 'Meeting cancelled.' : 'Meeting rescheduled.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to update meeting') }
    finally { setSaving(false) }
  }
  const addMinutes = async (event: FormEvent) => {
    event.preventDefault()
    if (!detail || !minutes.trim()) return
    setSaving(true); setError('')
    try { await apiFetch(`${base}/${detail._id}/minutes`, { method: 'POST', token, body: JSON.stringify({ text: minutes }) }); await open(detail._id); setMessage('Minutes saved and project members notified.') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to save minutes') }
    finally { setSaving(false) }
  }

  return <Card className="border-0 shadow-sm"><CardBody>
    <div className="d-flex align-items-center justify-content-between gap-2 mb-3"><h4 className="card-title mb-0">{showCreate ? 'Schedule project meeting' : 'Project Meetings & Minutes'}</h4>{canWrite && !showCreate && <Button size="sm" onClick={() => { setError(''); setMessage(''); setMeetingType('online'); setShowCreate(true) }}>Schedule meeting</Button>}</div>
    {error && !showCreate && !detail && <Alert variant="danger" role="alert">{error}</Alert>}
    {message && <Alert variant="success" role="status">{message}</Alert>}
    {showCreate ? <>
      <p className="text-muted">Project members receive an invitation email when email is configured.</p>
      {error && <Alert variant="danger" role="alert">{error}</Alert>}
      <Form onSubmit={create}>
        <Row className="g-3 align-items-start">
          <Form.Group as={Col} lg={6} controlId="project-meeting-title">
            <Form.Label className="fs-14 mb-1">Meeting title</Form.Label>
            <Form.Control name="title" placeholder="Enter meeting title" required maxLength={160} />
          </Form.Group>
          <Form.Group as={Col} lg={6} controlId="project-meeting-type">
            <Form.Label className="fs-14 mb-1">Meeting type</Form.Label>
            <Form.Select value={meetingType} onChange={(event) => setMeetingType(event.target.value as 'online' | 'in-person')}>
              <option value="online">Online</option><option value="in-person">In person</option>
            </Form.Select>
          </Form.Group>
          <Form.Group as={Col} lg={4} md={6} controlId="project-meeting-date">
            <Form.Label className="fs-14 mb-1">Date and time</Form.Label>
            <Form.Control name="startAt" type="datetime-local" required />
          </Form.Group>
          <Form.Group as={Col} lg={4} md={6} controlId="project-meeting-duration">
            <Form.Label className="fs-14 mb-1">Duration in minutes</Form.Label>
            <Form.Control name="durationMinutes" type="number" defaultValue={30} min={15} max={480} required />
          </Form.Group>
          <Form.Group as={Col} lg={4} md={6} controlId="project-meeting-link">
            <Form.Label className="fs-14 mb-1">{meetingType === 'online' ? 'Google Meet link' : 'Meeting place'}</Form.Label>
            <Form.Control key={meetingType} name="location" type={meetingType === 'online' ? 'url' : 'text'} placeholder={meetingType === 'online' ? 'https://meet.google.com/…' : 'Office, venue or address'} required maxLength={300} />
          </Form.Group>
          <Form.Group as={Col} xs={12} controlId="project-meeting-agenda">
            <Form.Label className="fs-14 mb-1">Agenda</Form.Label>
            <Form.Control name="agenda" as="textarea" rows={3} maxLength={2000} placeholder="What will be discussed?" />
          </Form.Group>
          <Col xs={12} className="d-flex justify-content-end gap-2 border-top pt-3 mt-1">
            <Button type="submit" disabled={saving}>{saving ? 'Scheduling…' : 'Schedule meeting'}</Button>
            <Button variant="light" type="button" onClick={() => { setShowCreate(false); setError('') }} disabled={saving}>Cancel</Button>
          </Col>
        </Row>
      </Form>
    </> : loading ? <p role="status">Loading meetings…</p> : !items.length ? <p className="text-muted mb-0">No project meetings yet.</p> : <><Table responsive hover className="align-middle"><thead><tr><th>Meeting</th><th>When</th><th>Type</th><th>Status</th><th /></tr></thead><tbody>{items.map((item) => <tr key={item._id}><td>{item.title}</td><td>{new Date(item.startAt).toLocaleString()}</td><td>{item.meetingType === 'in-person' ? 'In person' : 'Online'}</td><td>{item.status}</td><td><Button variant="outline-primary" size="sm" onClick={() => void open(item._id)}>View</Button></td></tr>)}</tbody></Table><div className="d-flex gap-2 align-items-center"><Button size="sm" variant="outline-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page} · {total} meetings</span><Button size="sm" variant="outline-secondary" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Next</Button></div></>}
    <Modal show={Boolean(detail)} onHide={() => { if (!saving) { setDetail(undefined); setRescheduling(false) } }} centered size="lg"><Modal.Header closeButton><Modal.Title>{detail?.title}</Modal.Title></Modal.Header><Modal.Body>{error && <Alert variant="danger">{error}</Alert>}{detail && <><p>{new Date(detail.startAt).toLocaleString()} · {detail.durationMinutes} minutes · {detail.status}</p><p>Organizer: {detail.organizer?.name || 'Unknown'}</p>{detail.location && (detail.meetingType === 'online' ? <p><a href={detail.location} target="_blank" rel="noreferrer">Join Google Meet</a></p> : <p>Place: {detail.location}</p>)}{detail.agenda && <p style={{ whiteSpace: 'pre-wrap' }}>{detail.agenda}</p>}{canWrite && (detail.organizer?._id === userId || ownerId === userId) && ['SCHEDULED', 'RESCHEDULED'].includes(detail.status) && <>
      <div className="d-flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void complete()} disabled={saving}>Mark completed</Button>
        <Button size="sm" variant="outline-primary" onClick={() => setRescheduling(!rescheduling)} disabled={saving}>Reschedule</Button>
        <Button size="sm" variant="outline-danger" onClick={() => void changeSchedule('cancel')} disabled={saving}>Cancel meeting</Button>
      </div>
      {rescheduling && <Form className="mt-3" onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        const values = new FormData(event.currentTarget)
        void changeSchedule('reschedule', { startAt: new Date(String(values.get('startAt'))).toISOString(), durationMinutes: Number(values.get('durationMinutes')), reason: values.get('reason') })
      }}><Row className="g-3">
        <Form.Group as={Col} md={6} controlId="reschedule-project-meeting-date"><Form.Label>New date and time</Form.Label><Form.Control name="startAt" type="datetime-local" required /></Form.Group>
        <Form.Group as={Col} md={6} controlId="reschedule-project-meeting-duration"><Form.Label>Duration in minutes</Form.Label><Form.Control name="durationMinutes" type="number" defaultValue={detail.durationMinutes} min={15} max={480} required /></Form.Group>
        <Form.Group as={Col} xs={12} controlId="reschedule-project-meeting-reason"><Form.Label>Note (optional)</Form.Label><Form.Control name="reason" maxLength={500} /></Form.Group>
        <Col xs={12}><Button type="submit" size="sm" disabled={saving}>Save new schedule</Button></Col>
      </Row></Form>}
    </>}<h5 className="mt-4">Minutes of meeting</h5>{detail.minutes?.length ? detail.minutes.map((item) => <div className="border rounded p-3 mb-2" key={item._id}><div className="text-muted small">{item.createdBy?.name || 'Project member'} · {new Date(item.createdAt).toLocaleString()}</div><div style={{ whiteSpace: 'pre-wrap' }}>{item.text}</div></div>) : <p className="text-muted">No minutes added yet.</p>}{canWrite && detail.status === 'COMPLETED' && <Form onSubmit={addMinutes}><Form.Group controlId="project-meeting-minutes"><Form.Label>Add minutes</Form.Label><Form.Control as="textarea" rows={4} maxLength={4000} value={minutes} onChange={(event) => setMinutes(event.target.value)} required /></Form.Group><Button className="mt-2" type="submit" disabled={saving || !minutes.trim()}>Save minutes</Button></Form>}</>}</Modal.Body></Modal>
  </CardBody></Card>
}
