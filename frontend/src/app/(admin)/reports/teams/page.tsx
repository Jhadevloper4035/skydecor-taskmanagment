import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import { useAuthContext } from '@/context/useAuthContext'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'
import type { UserType } from '@/types/auth'
import { useEffect, useMemo, useState } from 'react'
import { Alert, Badge, Card, CardBody, Table } from 'react-bootstrap'
import { Link } from 'react-router-dom'

type Person = Pick<UserType, '_id' | 'name' | 'email' | 'role'>
type Task = { _id: string; assignee?: string | Person; status: string }
type Meeting = { _id: string; organizer?: string | Person; attendees?: Array<string | Person> }
type Todo = { _id: string; assignedTo?: string | Person; status: string }

const personId = (person?: string | Person) => person && typeof person === 'object' ? person._id : person || ''

const TeamReportsPage = () => {
  const { user } = useAuthContext()
  const token = useAuthStore((state) => state.token)
  const [users, setUsers] = useState<UserType[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [todos, setTodos] = useState<Todo[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token || user?.role !== 'director') return
    setLoading(true)
    setError('')
    Promise.all([
      apiFetch<{ data: UserType[] }>('/users/hierarchy', { token }),
      apiFetch<{ data: Task[] }>('/tasks', { token }),
      apiFetch<{ data: Meeting[] }>('/meetings', { token }),
      apiFetch<{ data: Todo[] }>('/todos', { token }),
    ])
      .then(([userResponse, taskResponse, meetingResponse, todoResponse]) => {
        setUsers(Array.isArray(userResponse.data) ? userResponse.data : [])
        setTasks(Array.isArray(taskResponse.data) ? taskResponse.data : [])
        setMeetings(Array.isArray(meetingResponse.data) ? meetingResponse.data : [])
        setTodos(Array.isArray(todoResponse.data) ? todoResponse.data : [])
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load team reports'))
      .finally(() => setLoading(false))
  }, [token, user?.role])

  const reports = useMemo(() => users.filter((user) => user.role === 'manager').map((manager) => {
    const teamLeads = users.filter((user) => user.role === 'team-lead' && user.manager === manager._id)
    const teamMemberIds = users.filter((user) => teamLeads.some((teamLead) => user.manager === teamLead._id)).map((user) => user._id)
    const teamIds = new Set([manager._id, ...teamLeads.map((teamLead) => teamLead._id), ...teamMemberIds])
    const belongsToTeam = (person?: string | Person) => teamIds.has(personId(person))

    return {
      manager,
      teamLeads: teamLeads.length,
      members: teamMemberIds.length,
      openTasks: tasks.filter((task) => belongsToTeam(task.assignee) && task.status !== 'Done').length,
      completedTasks: tasks.filter((task) => belongsToTeam(task.assignee) && task.status === 'Done').length,
      meetings: meetings.filter((meeting) => belongsToTeam(meeting.organizer) || meeting.attendees?.some(belongsToTeam)).length,
      openTodos: todos.filter((todo) => belongsToTeam(todo.assignedTo) && todo.status !== 'Completed').length,
    }
  }), [meetings, tasks, todos, users])

  if (user?.role !== 'director') return <Alert variant="warning">Team Reports are available to Directors only.</Alert>

  return <>
    <PageBreadcrumb subName="Reports" title="Team Reports" />
    <PageMetaData title="Team Reports" />
    <Card className="border-0 shadow-sm">
      <CardBody>
        <div className="mb-4"><div className="text-primary text-uppercase fw-semibold fs-13 mb-1">Director reports</div><h3 className="mb-1">Team Reports</h3><div className="text-muted">Live activity totals for your manager, team lead, and team member branches.</div></div>
        {error && <Alert variant="danger">{error}</Alert>}
        {loading ? <div className="py-5 text-center"><Spinner className="spinner-border-sm me-2" tag="span" />Loading team reports...</div> : !reports.length ? <Alert variant="info" className="mb-0">No manager teams are available yet.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0" style={{ minWidth: 850 }}><thead><tr><th>Manager</th><th>Team leads</th><th>Members</th><th>Open tasks</th><th>Completed</th><th>Meetings</th><th>Open todos</th><th /></tr></thead><tbody>{reports.map((report) => <tr key={report.manager._id}><td><div className="fw-semibold">{report.manager.name}</div><div className="text-muted fs-13">{report.manager.email}</div></td><td>{report.teamLeads}</td><td>{report.members}</td><td><Badge bg={report.openTasks ? 'warning' : 'light'} text={report.openTasks ? 'dark' : 'dark'}>{report.openTasks}</Badge></td><td><Badge bg="success">{report.completedTasks}</Badge></td><td>{report.meetings}</td><td>{report.openTodos}</td><td><Link className="btn btn-sm btn-outline-primary" to={`/users/managers/${report.manager._id}`}>View team</Link></td></tr>)}</tbody></Table></div>}
      </CardBody>
    </Card>
  </>
}

export default TeamReportsPage
