import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, Row, Table } from 'react-bootstrap'

import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import InfoTooltip from '@/components/InfoTooltip'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'

type Person = { _id: string; name: string; role: string }
type Department = { _id: string; name: string; code: string; manager?: Person }

const Departments = () => {
  const token = useAuthStore((state) => state.token)
  const [people, setPeople] = useState<Person[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [people, departmentList] = await Promise.all([
        apiFetch<{ data: Person[] }>('/projects/people', { token }),
        apiFetch<{ data: Department[]; meta: { total: number } }>(`/projects/departments?page=${page}`, { token }),
      ])
      setPeople(people.data)
      setDepartments(departmentList.data)
      setTotal(departmentList.meta.total)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load departments')
    } finally { setLoading(false) }
  }, [token, page])

  useEffect(() => { void load() }, [load])

  const createDepartment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setSaving(true); setError(''); setMessage('')
    try {
      await apiFetch<{ data: Department }>('/projects/departments', {
        method: 'POST', token, body: JSON.stringify({
          name: data.get('name'),
          code: data.get('code'),
          manager: data.get('manager'),
          teamLeads: data.getAll('teamLeads'),
          teamMembers: data.getAll('teamMembers'),
        }),
      })
      form.reset()
      setMessage('Department created.')
      if (page === 1) await load()
      else setPage(1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create department')
    } finally { setSaving(false) }
  }

  return <>
    <PageMetaData title="Departments" />
    <Row className="justify-content-center"><Col xl={11} xxl={10}>
    <PageBreadcrumb subName="Project Management" title="Departments" />
    {error && <Alert variant="danger" role="alert">{error} <Button variant="link" size="sm" onClick={load}>Retry</Button></Alert>}
    {message && <Alert variant="success" role="status">{message}</Alert>}
    {loading ? <p role="status">Loading departments…</p> : <>
      <Card className="border-0 shadow-sm mb-3"><CardBody className="p-3 p-lg-4">
        <div className="d-flex align-items-start justify-content-between gap-3 border-bottom pb-3 mb-4"><div><h4 className="card-title mb-1">Create Department</h4></div><span className="avatar-md rounded-circle bg-primary bg-opacity-10 text-primary d-inline-flex align-items-center justify-content-center flex-shrink-0"><IconifyIcon icon="bx:buildings" className="fs-20" /></span></div>
        <Form onSubmit={createDepartment}>
          <Row className="g-3">
            <Form.Group as={Col} lg={6} controlId="department-name"><Form.Label>Department name</Form.Label><Form.Control name="name" placeholder="Marketing" maxLength={120} required /></Form.Group>
            <Form.Group as={Col} lg={6} controlId="department-code"><Form.Label>Department code</Form.Label><InfoTooltip label="department code" text="Use 2–30 letters, numbers, hyphens or underscores." /><Form.Control name="code" placeholder="MARKETING" pattern="[A-Za-z0-9][A-Za-z0-9_-]{1,29}" title="Use 2–30 letters, numbers, hyphens or underscores." maxLength={30} required /></Form.Group>
            <Form.Group as={Col} lg={6} controlId="department-manager"><Form.Label>Department manager (optional)</Form.Label><Form.Select name="manager" defaultValue=""><option value="">No manager assigned</option>{people.filter((person) => ['director', 'manager'].includes(person.role)).map((person) => <option key={person._id} value={person._id}>{person.name} ({person.role})</option>)}</Form.Select></Form.Group>
            <Form.Group as={Col} lg={6} controlId="department-team-leads"><Form.Label>Team leads (optional)</Form.Label><Form.Select name="teamLeads" multiple aria-label="Team leads">{people.filter((person) => person.role === 'team-lead').map((person) => <option key={person._id} value={person._id}>{person.name}</option>)}</Form.Select><Form.Text className="text-muted">Hold Ctrl or Command to select more than one.</Form.Text></Form.Group>
            <Form.Group as={Col} lg={6} controlId="department-team-members"><Form.Label>Team members (optional)</Form.Label><Form.Select name="teamMembers" multiple aria-label="Team members">{people.filter((person) => !['admin', 'superadmin', 'director', 'manager', 'team-lead'].includes(person.role)).map((person) => <option key={person._id} value={person._id}>{person.name} ({person.role})</option>)}</Form.Select><Form.Text className="text-muted">People can belong to one department at a time.</Form.Text></Form.Group>
          </Row>
          <Button className="mt-4" type="submit" disabled={saving}>{saving ? 'Creating…' : 'Create department'}</Button>
        </Form>
      </CardBody></Card>
      <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4">
        <h4 className="card-title border-bottom pb-3 mb-4">Departments</h4>
        {!departments.length ? <p className="text-muted mb-0">No departments yet.</p> : <Table responsive hover className="align-middle mb-0"><thead><tr><th>Name</th><th>Code</th><th>Manager</th></tr></thead><tbody>{departments.map((department) => <tr key={department._id}><td>{department.name}</td><td>{department.code}</td><td>{department.manager?.name || '—'}</td></tr>)}</tbody></Table>}
        {total > 20 && <div className="d-flex align-items-center gap-2 mt-3"><Button size="sm" variant="outline-secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page} of {Math.ceil(total / 20)}</span><Button size="sm" variant="outline-secondary" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Next</Button></div>}
      </CardBody></Card>
    </>}
    </Col></Row>
  </>
}

export default Departments
