import { useEffect, useState, type FormEvent } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, Row } from 'react-bootstrap'
import ReactSelect from 'react-select'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import InfoTooltip from '@/components/InfoTooltip'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'

type Project = { _id: string; name: string; code: string }
type ProjectOption = { value: string; label: string }

export default function ProjectMeetingsPage() {
  const token = useAuthStore((state) => state.token)
  const user = useAuthStore((state) => state.user)
  const [project, setProject] = useState<ProjectOption | null>(null)
  const [options, setOptions] = useState<ProjectOption[]>([])
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [projectError, setProjectError] = useState('')
  const [meetingType, setMeetingType] = useState<'online' | 'in-person'>('online')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const canSchedule = Boolean(user && user.role !== 'admin' && user.role !== 'superadmin')

  useEffect(() => {
    if (!token || !canSchedule) return
    let active = true
    setLoading(true)
    setProjectError('')
    const query = new URLSearchParams({ page: String(page), search, meetingEligible: 'true' })
    apiFetch<{ data: Project[]; meta: { total: number } }>(`/projects?${query}`, { token })
      .then((result) => {
        if (!active) return
        const projects = result.data.map((item) => ({ value: item._id, label: `${item.name} (${item.code})` }))
        setOptions((current) => page === 1 ? projects : [...new Map([...current, ...projects].map((item) => [item.value, item])).values()])
        setTotal(result.meta.total)
      })
      .catch((cause) => { if (active) setProjectError(cause instanceof Error ? cause.message : 'Unable to load projects') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [token, canSchedule, page, search])

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!project || saving) {
      if (!project) setError('Select a project')
      return
    }
    const form = event.currentTarget
    const data = new FormData(form)
    setSaving(true); setError(''); setMessage('')
    try {
      await apiFetch(`/projects/${encodeURIComponent(project.value)}/meetings`, {
        method: 'POST', token,
        body: JSON.stringify({ title: data.get('title'), agenda: data.get('agenda'), startAt: new Date(String(data.get('startAt'))).toISOString(), durationMinutes: Number(data.get('durationMinutes')), meetingType, location: data.get('location') }),
      })
      form.reset(); setProject(null); setMeetingType('online')
      setMessage('Meeting saved. Invitations will be processed; email requires configured SMTP.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to schedule meeting') }
    finally { setSaving(false) }
  }

  return <>
    <PageMetaData title="Project Meetings" /><PageBreadcrumb subName="Project Management" title="Project Meetings" />
    <Card className="border-0 shadow-sm"><CardBody>
      <h4 className="card-title mb-3">Schedule project meeting<InfoTooltip label="meeting invitations" text="Project members receive an invitation email when email is configured." /></h4>
      {!canSchedule && <Alert variant="info">Project owners and collaborators can schedule meetings. Admin access is read-only.</Alert>}
      {projectError && <Alert variant="danger" role="alert">{projectError}</Alert>}
      {error && <Alert variant="danger" role="alert">{error}</Alert>}
      {message && <Alert variant="success" role="status">{message}</Alert>}
      <Form onSubmit={create} onReset={() => { setProject(null); setMeetingType('online'); setError(''); setMessage('') }}>
        <Row className="g-3 align-items-start">
          <Form.Group as={Col} xs={12} controlId="project-meeting-project">
            <Form.Label className="fs-14 mb-1">Project</Form.Label><InfoTooltip label="meeting project" text="Select a project you own or collaborate on. Its active members and viewers will be invited." />
            <ReactSelect<ProjectOption> classNamePrefix="react-select" styles={{ control: (base, state) => ({ ...base, backgroundColor: 'var(--bs-secondary-bg)', borderColor: state.isFocused ? 'var(--bs-primary)' : 'var(--bs-input-border-color)', outline: state.isFocused ? '2px solid var(--bs-primary)' : undefined, minHeight: 46 }), singleValue: (base) => ({ ...base, color: 'var(--bs-body-color)' }), input: (base) => ({ ...base, color: 'var(--bs-body-color)' }), menu: (base) => ({ ...base, backgroundColor: 'var(--bs-secondary-bg)' }), option: (base, state) => ({ ...base, color: state.isSelected ? '#fff' : 'var(--bs-body-color)', backgroundColor: state.isSelected ? 'var(--bs-primary)' : state.isFocused ? 'var(--bs-tertiary-bg)' : 'transparent' }) }} inputId="project-meeting-project" options={options} value={project} onChange={(value) => { setProject(value); if (search) { setSearch(''); setPage(1); setOptions([]) } }} isDisabled={!canSchedule || saving} isLoading={loading} placeholder="Select or search for a project" noOptionsMessage={() => projectError ? 'Unable to load projects' : 'No projects found'} filterOption={null} onInputChange={(value, meta) => { if (meta.action === 'input-change') { setOptions([]); setTotal(0); setPage(1); setSearch(value.slice(0, 100)) } }} onMenuScrollToBottom={() => { if (!loading && options.length < total) setPage((current) => current + 1) }} />
          </Form.Group>
          <Form.Group as={Col} lg={6} controlId="project-meeting-title"><Form.Label className="fs-14 mb-1">Meeting title</Form.Label><Form.Control name="title" placeholder="Enter meeting title" required maxLength={160} disabled={!canSchedule || saving} /></Form.Group>
          <Form.Group as={Col} lg={6} controlId="project-meeting-type"><Form.Label className="fs-14 mb-1">Meeting type</Form.Label><InfoTooltip label="meeting type" text="Choose online for Google Meet or in person for a physical location." /><Form.Select value={meetingType} onChange={(event) => setMeetingType(event.target.value as 'online' | 'in-person')} disabled={!canSchedule || saving}><option value="online">Online</option><option value="in-person">In person</option></Form.Select></Form.Group>
          <Form.Group as={Col} lg={4} md={6} controlId="project-meeting-date"><Form.Label className="fs-14 mb-1">Date and time</Form.Label><InfoTooltip label="meeting date and time" text="Choose a future date and time in your device’s local timezone." /><Form.Control name="startAt" type="datetime-local" required disabled={!canSchedule || saving} /></Form.Group>
          <Form.Group as={Col} lg={4} md={6} controlId="project-meeting-duration"><Form.Label className="fs-14 mb-1">Duration in minutes</Form.Label><InfoTooltip label="meeting duration" text="Enter a duration between 15 and 480 minutes." /><Form.Control name="durationMinutes" type="number" defaultValue={30} min={15} max={480} required disabled={!canSchedule || saving} /></Form.Group>
          <Form.Group as={Col} lg={4} md={6} controlId="project-meeting-link"><Form.Label className="fs-14 mb-1">{meetingType === 'online' ? 'Google Meet link' : 'Meeting place'}</Form.Label><InfoTooltip label="meeting location" text={meetingType === 'online' ? 'Use an existing HTTPS Google Meet link. The app does not create one.' : 'Enter the venue or address for the meeting.'} /><Form.Control key={meetingType} name="location" type={meetingType === 'online' ? 'url' : 'text'} placeholder={meetingType === 'online' ? 'https://meet.google.com/…' : 'Office, venue or address'} required maxLength={300} disabled={!canSchedule || saving} /></Form.Group>
          <Form.Group as={Col} xs={12} controlId="project-meeting-agenda"><Form.Label className="fs-14 mb-1">Agenda</Form.Label><InfoTooltip label="meeting agenda" text="Optionally describe what the meeting will cover." /><Form.Control name="agenda" as="textarea" rows={3} maxLength={2000} placeholder="What will be discussed?" disabled={!canSchedule || saving} /></Form.Group>
          <Col xs={12} className="d-flex justify-content-end gap-2 border-top pt-3 mt-1"><Button type="submit" disabled={!canSchedule || saving}>{saving ? 'Scheduling…' : 'Schedule meeting'}</Button><Button type="reset" variant="light" disabled={saving}>Clear</Button></Col>
        </Row>
      </Form>
    </CardBody></Card>
  </>
}
