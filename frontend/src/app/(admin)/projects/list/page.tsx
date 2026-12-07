import { useEffect, useState } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, Row, Table } from 'react-bootstrap'
import { Link, useLocation } from 'react-router-dom'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'

type Department = { _id: string; name: string }
type Project = { _id: string; name: string; code: string; department?: Department; departments?: Department[]; owner?: { name: string }; members?: { _id: string; name: string }[] }

export default function ProjectList() {
  const token = useAuthStore((state) => state.token)
  const isMonitor = useLocation().pathname === '/projects/monitor'
  const title = isMonitor ? 'Project Monitor' : 'Projects'
  const [projects, setProjects] = useState<Project[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [search, setSearch] = useState('')
  const [department, setDepartment] = useState('')
  const [owner, setOwner] = useState('')
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    apiFetch<{ data: Department[] }>('/projects/departments', { token })
      .then((result) => { if (active) setDepartments(result.data) })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load departments') })
    return () => { active = false }
  }, [token])
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    const query = new URLSearchParams({ page: String(page), search, department, owner })
    apiFetch<{ data: Project[]; meta: { total: number } }>(`/projects?${query}`, { token })
      .then((result) => { if (active) { setProjects(result.data); setTotal(result.meta.total) } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load projects') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [token, page, search, department, owner])

  return <>
    <PageMetaData title={title} /><PageBreadcrumb subName="Project Management" title={title} />
    {error && <Alert variant="danger" role="alert">{error}</Alert>}
    <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4">
      <div className="border-bottom pb-3 mb-4"><h4 className="card-title mb-1">{title}</h4>{isMonitor && <p className="text-muted mb-0">Active projects across the organization.</p>}</div>
      <Row className="g-3 mb-4">
        <Form.Group as={Col} md={isMonitor ? 6 : 5} controlId="project-search"><Form.Label>Search</Form.Label><Form.Control value={search} maxLength={100} placeholder="Project name or code" onChange={(event) => { setSearch(event.target.value); setPage(1) }} /></Form.Group>
        <Form.Group as={Col} md={isMonitor ? 6 : 4} controlId="project-department-filter"><Form.Label>Department</Form.Label><Form.Select value={department} onChange={(event) => { setDepartment(event.target.value); setPage(1) }}><option value="">All departments</option>{departments.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</Form.Select></Form.Group>
        {!isMonitor && <Form.Group as={Col} md={3} controlId="project-owner-filter"><Form.Label>Owner</Form.Label><Form.Select value={owner} onChange={(event) => { setOwner(event.target.value); setPage(1) }}><option value="">All owners</option><option value="me">Owned by me</option></Form.Select></Form.Group>}
      </Row>
      {loading ? <p role="status">Loading projects…</p> : !error && (projects.length ? <>
        <Table responsive hover className="align-middle mb-0">
          <thead className="table-light"><tr><th className="py-3">Project</th><th className="py-3">Departments</th><th className="py-3">Owner</th><th className="py-3">Collaborators</th><th className="py-3 text-end">Action</th></tr></thead>
          <tbody>{projects.map((project) => <tr key={project._id}>
            <td className="py-3"><Link to={`/projects/${project._id}`} className="fw-semibold">{project.name}</Link><div className="text-muted fs-13">{project.code}</div></td>
            <td className="py-3">{project.departments?.length ? project.departments.map((item) => item.name).join(', ') : project.department?.name || '—'}</td>
            <td className="py-3">{project.owner?.name || '—'}</td>
            <td className="py-3">{project.members?.length ? project.members.map((member) => <div key={member._id}>{member.name}</div>) : '—'}</td>
            <td className="py-3 text-end text-nowrap"><Link className="btn btn-outline-primary btn-sm" to={`/projects/${project._id}`}>View project</Link></td>
          </tr>)}</tbody>
        </Table>
        <div className="d-flex align-items-center gap-2 mt-4"><Button variant="outline-primary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page} · {total} projects</span><Button variant="outline-primary" size="sm" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Next</Button></div>
      </> : <p className="text-muted mb-0">No projects match these filters.</p>)}
    </CardBody></Card>
  </>
}
