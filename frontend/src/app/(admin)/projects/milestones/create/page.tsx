import { useEffect, useState, type FormEvent } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, Row } from 'react-bootstrap'
import { Link, useSearchParams } from 'react-router-dom'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'

type Project = { _id: string; name: string; code: string; owner?: { _id: string }; members?: { _id: string }[] }

export default function CreateMilestone() {
  const token = useAuthStore((state) => state.token)
  const user = useAuthStore((state) => state.user)
  const [searchParams] = useSearchParams()
  const requestedProject = searchParams.get('project') || ''
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    apiFetch<{ data: Project[] }>('/projects', { token })
      .then((result) => setProjects(result.data.filter((project) => ['admin', 'superadmin'].includes(user?.role || '') || project.owner?._id === user?._id || project.members?.some((member) => member._id === user?._id))))
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load projects'))
      .finally(() => setLoading(false))
  }, [token, user?._id, user?.role])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setSaving(true); setError(''); setMessage('')
    try {
      await apiFetch('/projects/milestones', { method: 'POST', token, body: JSON.stringify({ project: data.get('project'), name: data.get('name'), dueDate: data.get('dueDate') }) })
      form.reset()
      setMessage('Milestone created.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create milestone')
    } finally { setSaving(false) }
  }

  return <>
    <PageMetaData title="Add Milestone" />
    <Row className="justify-content-center"><Col xl={11} xxl={10}>
    <PageBreadcrumb subName="Project Management" title="Add Milestone" />
    {error && <Alert variant="danger" role="alert">{error}</Alert>}
    {message && <Alert variant="success" role="status">{message} <Link to="/projects">Track projects</Link></Alert>}
    {loading ? <p role="status">Loading projects…</p> : <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4">
      <div className="d-flex align-items-start justify-content-between gap-3 border-bottom pb-3 mb-4"><div><h4 className="card-title mb-1">Add Milestone</h4></div><span className="avatar-md rounded-circle bg-primary bg-opacity-10 text-primary d-inline-flex align-items-center justify-content-center flex-shrink-0"><IconifyIcon icon="bx:flag" className="fs-20" /></span></div>
      {!projects.length && <Alert variant="info">No accessible projects yet.</Alert>}
      <Form onSubmit={submit}>
        <Row className="g-3">
          <Form.Group as={Col} lg={6} controlId="milestone-project"><Form.Label>Project</Form.Label><Form.Select name="project" required defaultValue={projects.some((project) => project._id === requestedProject) ? requestedProject : ''}><option value="">Select project</option>{projects.map((project) => <option key={project._id} value={project._id}>{project.name} ({project.code})</option>)}</Form.Select></Form.Group>
          <Form.Group as={Col} lg={6} controlId="milestone-name"><Form.Label>Milestone name</Form.Label><Form.Control name="name" maxLength={120} required /></Form.Group>
          <Form.Group as={Col} lg={6} controlId="milestone-deadline"><Form.Label>Deadline</Form.Label><Form.Control name="dueDate" type="date" required /></Form.Group>
        </Row>
        <Button className="mt-4" type="submit" disabled={saving || !projects.length}>{saving ? 'Saving…' : 'Add milestone'}</Button>
      </Form>
    </CardBody></Card>}
    </Col></Row>
  </>
}
