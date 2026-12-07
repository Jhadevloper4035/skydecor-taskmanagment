import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, CardBody, Form, Table } from 'react-bootstrap'
import { Link, useLocation } from 'react-router-dom'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import InfoTooltip from '@/components/InfoTooltip'
import Spinner from '@/components/Spinner'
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
    <Card><CardBody>
      <div className="d-flex align-items-center justify-content-between gap-3 flex-wrap mb-3"><h4 className="card-title mb-1">{title}{isMonitor && <InfoTooltip label="Project Monitor" text="Active projects across the organization." />}</h4><Badge bg="light" text="dark">{total} projects</Badge></div>
      {error && <Alert variant="danger" role="alert">{error}</Alert>}
      <div className="d-flex gap-2 flex-wrap">
        <Form.Group style={{ flex: '1 1 280px', minWidth: 0 }} controlId="project-search"><Form.Label className="visually-hidden">Search projects</Form.Label><div className="search-bar"><span><IconifyIcon icon="bx:search-alt" /></span><Form.Control type="search" value={search} maxLength={100} placeholder="Search project name or code" onChange={(event) => { setSearch(event.target.value); setPage(1) }} /></div></Form.Group>
        <Form.Group style={{ flex: '1 1 220px', minWidth: 0 }} controlId="project-department-filter"><Form.Label className="visually-hidden">Department</Form.Label><Form.Select value={department} onChange={(event) => { setDepartment(event.target.value); setPage(1) }}><option value="">All departments</option>{departments.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</Form.Select></Form.Group>
        {!isMonitor && <Form.Group style={{ flex: '1 1 190px', minWidth: 0 }} controlId="project-owner-filter"><Form.Label className="visually-hidden">Owner</Form.Label><Form.Select value={owner} onChange={(event) => { setOwner(event.target.value); setPage(1) }}><option value="">All owners</option><option value="me">Owned by me</option></Form.Select></Form.Group>}
        {(search || department || owner) && <Button variant="light" type="button" onClick={() => { setSearch(''); setDepartment(''); setOwner(''); setPage(1) }}>Clear filters</Button>}
      </div>
    </CardBody>
      <div className="table-responsive table-centered">
        <Table hover className="align-middle mb-0" style={{ minWidth: 850 }}>
          <thead className="bg-light bg-opacity-50"><tr><th className="border-0 py-2">Project</th><th className="border-0 py-2">Departments</th><th className="border-0 py-2">Owner</th><th className="border-0 py-2">Collaborators</th><th className="border-0 py-2 text-center">View</th></tr></thead>
          <tbody>{loading ? <tr><td colSpan={5} className="text-center py-5"><Spinner className="spinner-border-sm me-2" tag="span" />Loading projects…</td></tr> : error ? null : projects.map((project) => <tr key={project._id}>
            <td className="py-3"><Link to={`/projects/${project._id}`} className="fw-semibold">{project.name}</Link><div className="text-muted fs-13">{project.code}</div></td>
            <td className="py-3">{project.departments?.length ? project.departments.map((item) => item.name).join(', ') : project.department?.name || '—'}</td>
            <td className="py-3">{project.owner?.name || '—'}</td>
            <td className="py-3">{project.members?.length ? project.members.map((member) => <div key={member._id}>{member.name}</div>) : '—'}</td>
            <td className="py-3 text-center text-nowrap"><Link className="btn btn-soft-primary btn-sm" to={`/projects/${project._id}`}>View</Link></td>
          </tr>)}</tbody>
        </Table>
      </div>
      {!loading && !error && !projects.length && <div className="p-3"><Alert variant="info" className="mb-0">No projects found.</Alert></div>}
      {!loading && !error && total > 0 && <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 p-3"><span>Page {page} of {Math.ceil(total / 20)} · {total} projects</span><div className="d-flex gap-2"><Button variant="outline-secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Button variant="outline-secondary" size="sm" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Next</Button></div></div>}
    </Card>
  </>
}
