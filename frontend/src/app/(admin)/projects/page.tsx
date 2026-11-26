import PageMetaData from '@/components/PageTitle'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'
import type { UserType } from '@/types/auth'
import { FormEvent, useEffect, useState } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, Row, Table } from 'react-bootstrap'

type Department = { _id: string; name: string; code: string; manager?: UserType }
type Project = { _id: string; name: string; code: string; department: Department; owner: UserType; members: UserType[] }
type Milestone = { _id: string; name: string; project: Project; dueDate?: string; status: string }

const ProjectConfigurationPage = () => {
  const token = useAuthStore((state) => state.token)
  const [users, setUsers] = useState<UserType[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [milestones, setMilestones] = useState<Milestone[]>([])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const load = async () => {
    if (!token) return
    const [userData, departmentData, projectData, milestoneData] = await Promise.all([
      apiFetch<{ data: UserType[] }>('/users', { token }), apiFetch<{ data: Department[] }>('/projects/departments', { token }), apiFetch<{ data: Project[] }>('/projects', { token }), apiFetch<{ data: Milestone[] }>('/projects/milestones', { token }),
    ])
    setUsers(userData.data); setDepartments(departmentData.data); setProjects(projectData.data); setMilestones(milestoneData.data)
  }
  useEffect(() => { load().catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load project configuration')) }, [token])
  const submit = async (path: string, body: Record<string, unknown>, event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setMessage('')
    try { await apiFetch(path, { method: 'POST', token, body: JSON.stringify(body) }); await load(); setMessage('Saved') } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to save') }
  }
  return <><PageMetaData title="Project Configuration" />{error && <Alert variant="danger">{error}</Alert>}{message && <Alert variant="success">{message}</Alert>}
    <Row className="g-3"><Col lg={4}><Card><CardBody><h4>Create department</h4><Form onSubmit={(event) => { const data = new FormData(event.currentTarget); submit('/projects/departments', { name: data.get('name'), code: data.get('code'), manager: data.get('manager') }, event) }}><Form.Control className="mb-2" required name="name" placeholder="Name" /><Form.Control className="mb-2" required name="code" placeholder="Code" /><Form.Select className="mb-2" required name="manager"><option value="">Department owner</option>{users.filter((user) => ['director', 'manager'].includes(user.role)).map((user) => <option key={user._id} value={user._id}>{user.name}</option>)}</Form.Select><Button type="submit">Save department</Button></Form></CardBody></Card></Col>
      <Col lg={4}><Card><CardBody><h4>Create project</h4><Form onSubmit={(event) => { const data = new FormData(event.currentTarget); submit('/projects', { name: data.get('name'), code: data.get('code'), department: data.get('department'), owner: data.get('owner'), members: Array.from((event.currentTarget.elements.namedItem('members') as HTMLSelectElement).selectedOptions, (option) => option.value) }, event) }}><Form.Control className="mb-2" required name="name" placeholder="Name" /><Form.Control className="mb-2" required name="code" placeholder="Code" /><Form.Select className="mb-2" required name="department"><option value="">Department</option>{departments.map((department) => <option key={department._id} value={department._id}>{department.name}</option>)}</Form.Select><Form.Select className="mb-2" required name="owner"><option value="">Accountable owner</option>{users.map((user) => <option key={user._id} value={user._id}>{user.name} ({user.role})</option>)}</Form.Select><Form.Select className="mb-2" name="members" multiple>{users.map((user) => <option key={user._id} value={user._id}>{user.name} ({user.role})</option>)}</Form.Select><Button type="submit">Save project</Button></Form></CardBody></Card></Col>
      <Col lg={4}><Card><CardBody><h4>Create milestone</h4><Form onSubmit={(event) => { const data = new FormData(event.currentTarget); submit('/projects/milestones', { name: data.get('name'), project: data.get('project'), dueDate: data.get('dueDate') }, event) }}><Form.Control className="mb-2" required name="name" placeholder="Name" /><Form.Select className="mb-2" required name="project"><option value="">Project</option>{projects.map((project) => <option key={project._id} value={project._id}>{project.name}</option>)}</Form.Select><Form.Control className="mb-2" type="date" name="dueDate" /><Button type="submit">Save milestone</Button></Form></CardBody></Card></Col></Row>
    <Card className="mt-3"><CardBody><h4>Configured projects</h4><Table responsive hover><thead><tr><th>Project</th><th>Department</th><th>Owner</th><th>Team</th><th>Milestones</th></tr></thead><tbody>{projects.map((project) => <tr key={project._id}><td>{project.name} <small>{project.code}</small></td><td>{project.department?.name}</td><td>{project.owner?.name}</td><td>{project.members?.map((member) => member.name).join(', ') || '—'}</td><td>{milestones.filter((milestone) => milestone.project?._id === project._id).map((milestone) => milestone.name).join(', ') || '—'}</td></tr>)}</tbody></Table></CardBody></Card></>
}

export default ProjectConfigurationPage
