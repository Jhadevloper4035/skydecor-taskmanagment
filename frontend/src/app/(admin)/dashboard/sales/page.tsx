import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import InfoTooltip from '@/components/InfoTooltip'
import DashboardReminders from '@/components/DashboardReminders'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'
import { taskStatusLabel } from '@/utils/taskStatus'
import type { ApexOptions } from 'apexcharts'
import type { UserType } from '@/types/auth'
import type { DashboardTaskSummary } from '@/types/dashboard'
import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, CardBody, Col, Form, Row, Table } from 'react-bootstrap'
import ReactApexChart from 'react-apexcharts'
import { Link } from 'react-router-dom'

type TaskUser = Pick<UserType, '_id' | 'name' | 'email' | 'role'>
type Task = { _id: string; title?: string; project?: string; assignee?: string | TaskUser; createdBy?: string | TaskUser; accountableOwner?: string | TaskUser; status: string; priority: string; dueDate?: string; createdAt?: string; completedAt?: string }
type Meeting = { _id: string; title: string; organizer?: TaskUser; attendees?: TaskUser[]; startAt: string; durationMinutes: number; status: string; externalAttendee?: string }
type MeetingSummary = { upcoming: Meeting[]; upcomingTotal: number; participants: { _id: { people: string[]; when: 'today' | 'upcoming' | 'other' }; count: number }[] }
type Todo = { _id: string; title: string; status: 'Pending' | 'In-Progress' | 'Completed'; priority: 'Low' | 'Medium' | 'High'; dueDate?: string }
type MonthlyReport = { person: TaskUser; members?: number; tasks: number; completedTasks: number; meetings: number }
type CompletionSummary = { onTime: number; late: number }
type Project = { _id: string; name: string; code: string; owner?: { name?: string }; department?: { name?: string }; departments?: { name?: string }[] }
type DelayedMilestone = { _id: string; name: string; status: string; dueDate: string; project: { _id: string; name: string; code: string } }

const personName = (person?: TaskUser) => person?.name || 'Unassigned'
const taskOwner = (task: Task) => task.project ? task.createdBy : task.accountableOwner || task.createdBy
const dateKey = (value: string | Date, timezone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
const monthKey = (value: string | Date, timezone: string) => dateKey(value, timezone).slice(0, 7)
const dateTime = (value: string, timezone: string) => new Intl.DateTimeFormat(undefined, { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

const ManagerDashboard = () => {
  const token = useAuthStore((state) => state.token)
  const manager = useAuthStore((state) => state.user)
  const [users, setUsers] = useState<UserType[]>([])
  const [taskSummary, setTaskSummary] = useState<DashboardTaskSummary<Task>>()
  const [criticalPage, setCriticalPage] = useState(1)
  const [myCompletion, setMyCompletion] = useState<CompletionSummary>({ onTime: 0, late: 0 })
  const [meetingSummary, setMeetingSummary] = useState<MeetingSummary>({ upcoming: [], upcomingTotal: 0, participants: [] })
  const [todos, setTodos] = useState<Todo[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [projects, setProjects] = useState<Project[]>([])
  const [projectsLoading, setProjectsLoading] = useState(false)
  const [projectsError, setProjectsError] = useState('')
  const [delayedMilestones, setDelayedMilestones] = useState<DelayedMilestone[]>([])
  const [milestonePage, setMilestonePage] = useState(1)
  const [milestoneTotal, setMilestoneTotal] = useState(0)
  const [milestoneLoading, setMilestoneLoading] = useState(false)
  const [milestoneError, setMilestoneError] = useState('')
  const timezone = manager?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const [departmentReportMonth, setDepartmentReportMonth] = useState(() => monthKey(new Date(), timezone))

  useEffect(() => {
    if (!token) return
    let active = true
    setLoading(true)
    setError('')
    const requests = manager?.role === 'director'
      ? Promise.all([
        apiFetch<{ data: UserType[] }>('/users/hierarchy', { token }),
        apiFetch<{ data: DashboardTaskSummary<Task> }>(`/tasks/dashboard-summary?month=${departmentReportMonth}&page=${criticalPage}`, { token }),
      ])
      : manager?.role === 'manager'
      ? Promise.all([
        apiFetch<{ data: UserType[] }>('/users', { token }),
        apiFetch<{ data: DashboardTaskSummary<Task> }>(`/tasks/dashboard-summary?month=${departmentReportMonth}&page=${criticalPage}`, { token }),
        apiFetch<{ data: CompletionSummary }>('/tasks/my-completion-summary', { token }),
        apiFetch<{ data: MeetingSummary }>('/meetings/dashboard-summary', { token }),
        apiFetch<{ data: Todo[] }>('/todos', { token }),
      ])
      : manager?.role === 'team-lead'
        ? Promise.all([
          apiFetch<{ data: DashboardTaskSummary<Task> }>(`/tasks/dashboard-summary?month=${departmentReportMonth}&page=${criticalPage}`, { token }),
          apiFetch<{ data: Todo[] }>('/todos', { token }),
          apiFetch<{ data: MeetingSummary }>('/meetings/dashboard-summary', { token }),
          apiFetch<{ data: UserType[] }>('/users/hierarchy', { token }),
        ])
      : Promise.all([
        apiFetch<{ data: Todo[] }>('/todos', { token }),
        apiFetch<{ data: MeetingSummary }>('/meetings/dashboard-summary', { token }),
      ])
    requests
      .then((responses) => {
        if (!active) return
        if (manager?.role === 'director') {
          const [userResponse, taskResponse] = responses as [{ data: UserType[] }, { data: DashboardTaskSummary<Task> }]
          setUsers(userResponse.data)
          setTaskSummary(taskResponse.data)
          return
        }
        if (manager?.role === 'manager') {
          const [userResponse, taskResponse, completionResponse, meetingResponse, todoResponse] = responses as [{ data: UserType[] }, { data: DashboardTaskSummary<Task> }, { data: CompletionSummary }, { data: MeetingSummary }, { data: Todo[] }]
          setUsers(userResponse.data)
          setTaskSummary(taskResponse.data)
          setMyCompletion(completionResponse.data)
          setMeetingSummary(meetingResponse.data)
          setTodos(todoResponse.data)
          return
        }
        if (manager?.role === 'team-lead') {
          const [taskResponse, todoResponse, meetingResponse, userResponse] = responses as [{ data: DashboardTaskSummary<Task> }, { data: Todo[] }, { data: MeetingSummary }, { data: UserType[] }]
          setTaskSummary(taskResponse.data)
          setTodos(todoResponse.data)
          setMeetingSummary(meetingResponse.data)
          setUsers(userResponse.data)
          return
        }
        const [todoResponse, meetingResponse] = responses as [{ data: Todo[] }, { data: MeetingSummary }]
        setTodos(todoResponse.data)
        setMeetingSummary(meetingResponse.data)
      })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : 'Unable to load the manager dashboard') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [manager?.role, token, departmentReportMonth, criticalPage])

  useEffect(() => {
    if (!token || !['director', 'manager'].includes(manager?.role || '')) return
    let active = true
    setMilestoneLoading(true); setMilestoneError('')
    apiFetch<{ data: DelayedMilestone[]; meta: { total: number } }>(`/projects/milestones/delayed?page=${milestonePage}`, { token })
      .then((result) => { if (active) { setDelayedMilestones(result.data); setMilestoneTotal(result.meta.total) } })
      .catch((cause) => { if (active) setMilestoneError(cause instanceof Error ? cause.message : 'Unable to load delayed milestones') })
      .finally(() => { if (active) setMilestoneLoading(false) })
    return () => { active = false }
  }, [manager?.role, token, milestonePage])

  useEffect(() => {
    if (!token || !['director', 'manager'].includes(manager?.role || '')) return
    let active = true
    setProjectsLoading(true)
    setProjectsError('')
    apiFetch<{ data: Project[] }>('/projects?page=1', { token })
      .then((result) => { if (active) setProjects(result.data) })
      .catch((cause) => { if (active) setProjectsError(cause instanceof Error ? cause.message : 'Unable to load projects') })
      .finally(() => { if (active) setProjectsLoading(false) })
    return () => { active = false }
  }, [manager?.role, token])

  const today = dateKey(new Date(), timezone)
  const groups = taskSummary?.assignees || []
  const groupFor = (id: string) => groups.find((group) => group._id === id)
  const totalFor = (ids: string[], field: keyof import('@/types/dashboard').DashboardTaskGroup) => groups.reduce((total, group) => total + (group._id && ids.includes(group._id) ? Number(group[field]) || 0 : 0), 0)
  const myTodos = todos.filter((todo) => todo.status !== 'Completed')
  const todayTodos = myTodos.filter((todo) => todo.dueDate && dateKey(todo.dueDate, timezone) === today)
  const upcomingMeetings = meetingSummary.upcoming
  const meetingCount = (ids: string[], when?: 'today' | 'upcoming') => meetingSummary.participants.reduce((sum, item) => sum + (item._id.people.some((id) => ids.includes(id)) && (!when || item._id.when === when) ? item.count : 0), 0)
  const activityStats = [
    { label: 'My Todos Due Today', value: todayTodos.length, variant: 'secondary', path: '/apps/todo' },
    { label: 'Upcoming Meetings', value: meetingSummary.upcomingTotal, variant: 'success', path: '/meetings?scope=upcoming' },
  ]
  const teamReport = users.map((user) => {
    const group = groupFor(user._id)
    return { user, open: group?.open || 0, done: group?.done || 0, dueToday: group?.dueToday || 0, overdue: group?.overdue || 0,
      todayMeetings: meetingCount([user._id], 'today'), upcomingMeetings: meetingCount([user._id], 'upcoming') }
  })
  const teamPendency = users.filter((user) => user.role === 'team-lead').map((teamLead) => {
    const ids = [teamLead._id, ...users.filter((user) => user.manager === teamLead._id).map((user) => user._id)]
    return { teamLead, members: ids.length - 1, critical: totalFor(ids, 'critical'), high: totalFor(ids, 'high'), inProgress: totalFor(ids, 'inProgress'), pending: totalFor(ids, 'open'), overdue: totalFor(ids, 'overdue') }
  })
  const monthlyReports: MonthlyReport[] = manager && ['manager', 'team-lead'].includes(manager.role)
    ? (manager.role === 'manager' ? users.filter((user) => user.role === 'team-lead') : users.filter((user) => user.manager === manager._id)).map((person) => {
      const ids = manager.role === 'manager' ? [person._id, ...users.filter((user) => user.manager === person._id).map((user) => user._id)] : [person._id]
      return { person, members: manager.role === 'manager' ? ids.length - 1 : undefined, tasks: totalFor(ids, 'total'), completedTasks: totalFor(ids, 'done'), meetings: meetingCount(ids) }
    }) : []
  const directorDepartments = manager?.role === 'director' ? users.filter((user) => user.role === 'manager' && (user.manager === manager._id || user.additionalDirectors?.includes(manager._id))).map((department) => {
    const leads = users.filter((user) => user.manager === department._id)
    const members = users.filter((user) => leads.some((lead) => lead._id === user.manager))
    const ids = [department._id, ...leads.map((lead) => lead._id), ...members.map((member) => member._id)]
    const tasks = totalFor(ids, 'monthTotal')
    const completed = totalFor(ids, 'monthDone')
    return { department, tasks, completed, pending: totalFor(ids, 'monthPending'), ongoing: totalFor(ids, 'monthOngoing'), delayed: totalFor(ids, 'monthDelayed'), progress: tasks ? Math.round(completed / tasks * 100) : 0 }
  }) : []
  const directorEscalations = taskSummary?.escalations || []
  const directorPendingDecisions = taskSummary?.decisions || []
  const directorAllTasks = taskSummary?.criticalTasks || []
  const escalationCount = groups.reduce((total, group) => total + group.escalations, 0)
  const decisionCount = taskSummary?.decisionTotal || 0

  const meetingTable = (title: string, items: Meeting[], emptyText: string, path: string) => (
    <Card className="h-100">
      <CardBody>
        <div className="d-flex justify-content-between align-items-center mb-3"><div><h4 className="card-title mb-1">{title}</h4><div className="text-muted">{meetingSummary.upcomingTotal} active</div></div><Link to={path} className="btn btn-sm btn-outline-primary">View all</Link></div>
        {!items.length ? <Alert variant="info" className="mb-0">{emptyText}</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0" style={{ minWidth: 620 }}><thead><tr><th>Meeting</th><th>Organizer</th><th>When</th><th>Status</th></tr></thead><tbody>{items.slice(0, 6).map((meeting) => <tr key={meeting._id}><td><div className="fw-semibold">{meeting.title}</div><div className="text-muted fs-13">{meeting.externalAttendee || 'Internal meeting'} · {meeting.durationMinutes} min</div></td><td>{personName(meeting.organizer)}</td><td>{dateTime(meeting.startAt, timezone)}</td><td><Badge bg={meeting.status === 'RESCHEDULED' ? 'warning' : 'primary'} text={meeting.status === 'RESCHEDULED' ? 'dark' : undefined}>{meeting.status}</Badge></td></tr>)}</tbody></Table></div>}
      </CardBody>
    </Card>
  )

  const todoList = (items: Todo[], emptyText: string) => (
    <Card className="h-100">
      <CardBody>
        <div className="d-flex justify-content-between align-items-center mb-3"><div><h4 className="card-title mb-1">My Todos</h4><div className="text-muted">{items.length} open</div></div><Badge bg="warning" text="dark">{todayTodos.length} due today</Badge></div>
        {!items.length ? <Alert variant="info" className="mb-0">{emptyText}</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0" style={{ minWidth: 420 }}><thead><tr><th>Todo</th><th>Due</th><th>Priority</th></tr></thead><tbody>{items.map((todo) => <tr key={todo._id}><td><div className="fw-semibold">{todo.title}</div><div className="text-muted fs-13">{todo.status}</div></td><td>{todo.dueDate ? <>{new Date(todo.dueDate).toLocaleDateString()}{dateKey(todo.dueDate, timezone) === today && <Badge bg="warning" text="dark" className="ms-2">Today</Badge>}</> : 'No date'}</td><td><Badge bg={todo.priority === 'High' ? 'danger' : todo.priority === 'Medium' ? 'warning' : 'success'} text={todo.priority === 'Medium' ? 'dark' : undefined}>{todo.priority}</Badge></td></tr>)}</tbody></Table></div>}
      </CardBody>
    </Card>
  )

  const monthlyReportTable = (title: string, description: string, personLabel: string) => (
    <Card className="mb-4"><CardBody><div className="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-3"><div><h4 className="card-title mb-1">{title}<InfoTooltip label={title} text={description} /></h4></div></div>{!monthlyReports.length ? <Alert variant="info" className="mb-0">No team activity is available.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0" style={{ minWidth: 760 }}><thead><tr><th>{personLabel}</th>{manager?.role === 'manager' && <th>Members</th>}<th>Tasks assigned</th><th>Tasks completed</th><th>Meetings</th></tr></thead><tbody>{monthlyReports.map((report) => <tr key={report.person._id}><td><div className="fw-semibold">{report.person.name}</div><div className="text-muted fs-13">{report.person.email}</div></td>{manager?.role === 'manager' && <td>{report.members}</td>}<td>{report.tasks}</td><td><Badge bg={report.completedTasks ? 'success' : 'light'} text={report.completedTasks ? undefined : 'dark'}>{report.completedTasks}</Badge></td><td>{report.meetings}</td></tr>)}</tbody></Table></div>}</CardBody></Card>
  )

  const delayedMilestoneCard = (<Card className="h-100"><CardBody><h4 className="card-title mb-3">Delayed Milestones<InfoTooltip label="delayed milestones" text="Unfinished milestones past their deadline in projects you can access." /></h4>{milestoneLoading ? <p role="status">Loading milestones…</p> : milestoneError ? <Alert variant="danger">{milestoneError}</Alert> : !delayedMilestones.length ? <Alert variant="info" className="mb-0">No delayed milestones.</Alert> : <><div className="table-responsive"><Table hover className="align-middle mb-0"><thead><tr><th>Milestone</th><th>Project ID</th><th>Due</th></tr></thead><tbody>{delayedMilestones.map((milestone) => <tr key={milestone._id}><td>{milestone.name}<div className="text-muted fs-13 text-capitalize">{milestone.status}</div></td><td><Link to={`/projects/${milestone.project._id}`}>{milestone.project.code}</Link><div className="text-muted fs-13">{milestone.project.name}</div></td><td>{milestone.dueDate.slice(0, 10)}</td></tr>)}</tbody></Table></div><div className="d-flex gap-2 align-items-center mt-3"><Button size="sm" variant="outline-secondary" disabled={milestonePage <= 1} onClick={() => setMilestonePage(milestonePage - 1)}>Previous</Button><span>Page {milestonePage} · {milestoneTotal} delayed</span><Button size="sm" variant="outline-secondary" disabled={milestonePage * 6 >= milestoneTotal} onClick={() => setMilestonePage(milestonePage + 1)}>Next</Button></div></>}</CardBody></Card>)

  if (manager?.role === 'director') {
    const reportingManagers = users.filter((user) => user.role === 'manager' && (user.reportingTo !== undefined ? user.reportingTo?.includes(manager._id) : user.manager === manager._id || user.additionalDirectors?.includes(manager._id)))
    const managerCompletion = reportingManagers.map((person) => ({ person, onTime: groupFor(person._id)?.monthOnTime || 0, late: groupFor(person._id)?.monthLate || 0 }))
    const monthlyTaskCount = directorDepartments.reduce((total, department) => total + department.tasks, 0)
    const completed = directorDepartments.reduce((total, department) => total + department.completed, 0)
    const pending = directorDepartments.reduce((total, department) => total + department.pending, 0)
    const ongoing = directorDepartments.reduce((total, department) => total + department.ongoing, 0)
    const delayed = directorDepartments.reduce((total, department) => total + department.delayed, 0)
    const progress = monthlyTaskCount ? Math.round((completed / monthlyTaskCount) * 100) : 0
    const completionPerformance = { onTime: groups.reduce((total, group) => total + group.monthOnTime, 0), delayed: groups.reduce((total, group) => total + group.monthLate, 0) }
    const completionChartOptions: ApexOptions = {
      labels: ['Completed on time', 'Completed late'],
      colors: ['#22c55e', '#ef4444'],
      legend: { position: 'bottom' },
      dataLabels: { enabled: true, formatter: (value) => `${Math.round(Number(value))}%` },
      tooltip: { y: { formatter: (value) => `${value} task${Number(value) === 1 ? '' : 's'}` } },
    }
    const managerChartOptions: ApexOptions = {
      chart: { type: 'bar', toolbar: { show: false } },
      plotOptions: { bar: { horizontal: true, borderRadius: 3 } },
      colors: ['#22c55e', '#ef4444'],
      xaxis: { categories: managerCompletion.map(({ person }) => person.name), title: { text: 'Completed tasks' }, labels: { formatter: (value) => String(Math.round(Number(value))) } },
      legend: { position: 'bottom' },
      dataLabels: { enabled: false },
      tooltip: { y: { formatter: (value) => `${value} task${Number(value) === 1 ? '' : 's'}` } },
    }
    const summary = [
      { label: 'Month Progress', value: `${progress}%`, note: `${completed} of ${monthlyTaskCount} tasks completed`, variant: 'success' },
      { label: 'Departments', value: directorDepartments.length, note: 'Manager-led teams', variant: 'primary' },
      { label: 'Pending Tasks', value: pending, note: 'Not started or blocked', variant: pending ? 'warning' : 'success' },
      { label: 'Ongoing Tasks', value: ongoing, note: 'In progress, review, or testing', variant: 'primary' },
      { label: 'Delayed Tasks', value: delayed, note: 'Open tasks past due', variant: delayed ? 'danger' : 'success' },
      { label: 'Escalations', value: escalationCount, note: 'Blocked or critical overdue', variant: escalationCount ? 'danger' : 'success' },
      { label: 'Pending Decisions', value: decisionCount, note: 'High-priority manager tasks', variant: decisionCount ? 'warning' : 'success' },
    ]

    return (
      <>
        <PageBreadcrumb title="Director Dashboard" subName="Dashboard" />
        <PageMetaData title="Director Dashboard" />
        <DashboardReminders />
        {error && <Alert variant="danger">{error}</Alert>}
        {loading && !users.length ? <div className="text-center py-5"><Spinner className="spinner-border-sm me-2" tag="span" />Loading director dashboard...</div> : <>
          <Row className="g-3 mb-3">{summary.slice(0, 4).map((stat) => <Col key={stat.label} sm={6} xl={3}><Card className="h-100"><CardBody className="p-3"><div className="text-muted fs-13">{stat.label}<InfoTooltip label={stat.label} text={stat.note} /></div><h2 className="mb-0 mt-1"><Badge bg={stat.variant} text={stat.variant === 'warning' ? 'dark' : undefined}>{stat.value}</Badge></h2></CardBody></Card></Col>)}</Row>
          <Row className="g-3 mb-4">{summary.slice(4).map((stat) => <Col key={stat.label} sm={6} xl={4}><Card className="h-100"><CardBody className="p-3"><div className="text-muted fs-13">{stat.label}<InfoTooltip label={stat.label} text={stat.note} /></div><h2 className="mb-0 mt-1"><Badge bg={stat.variant} text={stat.variant === 'warning' ? 'dark' : undefined}>{stat.value}</Badge></h2></CardBody></Card></Col>)}</Row>
          <Card className="mb-4"><CardBody>
            <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-3"><h4 className="card-title mb-0">Ongoing Projects<InfoTooltip label="ongoing projects" text="Recently created active projects you can access." /></h4><Link to="/projects" className="btn btn-sm btn-outline-primary">View all projects</Link></div>
            {projectsLoading ? <p className="mb-0" role="status">Loading projects…</p> : projectsError ? <Alert variant="danger" className="mb-0">{projectsError}</Alert> : !projects.length ? <Alert variant="info" className="mb-0">No active projects available.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0"><thead><tr><th>Project</th><th>Department</th><th>Owner</th><th className="text-end">Action</th></tr></thead><tbody>{projects.slice(0, 6).map((project) => <tr key={project._id}><td><div className="fw-semibold">{project.name}</div><div className="text-muted fs-13">{project.code}</div></td><td>{project.departments?.length ? project.departments.map((department) => department.name).filter(Boolean).join(', ') : project.department?.name || '—'}</td><td>{project.owner?.name || '—'}</td><td className="text-end"><Link to={`/projects/${project._id}`} className="btn btn-sm btn-outline-primary text-nowrap">View project</Link></td></tr>)}</tbody></Table></div>}
          </CardBody></Card>
          <div className="d-flex justify-content-end mb-3"><Form.Group controlId="director-report-month"><Form.Label className="small text-muted mb-1">Report month</Form.Label><Form.Control type="month" value={departmentReportMonth} onChange={(event) => setDepartmentReportMonth(event.target.value)} /></Form.Group></div>
          <Row className="g-3 mb-4">
            <Col xl={6}><Card className="h-100"><CardBody>
              <h4 className="card-title mb-3">Completed Task Performance<InfoTooltip label="completed task performance" text="On-time versus late completions across your hierarchy for the selected completion month. Tasks without a deadline or completion time are excluded." /></h4>
              {completionPerformance.onTime + completionPerformance.delayed ? <ReactApexChart options={completionChartOptions} series={[completionPerformance.onTime, completionPerformance.delayed]} type="pie" height={300} /> : <Alert variant="info" className="mb-0">No completed tasks with both a deadline and completion time are available for this month.</Alert>}
            </CardBody></Card></Col>
            <Col xl={6}><Card className="h-100"><CardBody>
              <h4 className="card-title mb-3">Reporting Managers’ Task Completion<InfoTooltip label="manager task completion" text="Tasks assigned directly to each reporting manager and completed in the selected month. Tasks without a deadline or completion time are excluded." /></h4>
              {!managerCompletion.length ? <Alert variant="info" className="mb-0">No managers report to you yet.</Alert> : !managerCompletion.some((item) => item.onTime + item.late) ? <Alert variant="info" className="mb-0">No reporting managers completed tasks with a deadline this month.</Alert> : <div style={{ maxHeight: 460, overflowY: 'auto' }}><ReactApexChart options={managerChartOptions} series={[{ name: 'Completed on time', data: managerCompletion.map((item) => item.onTime) }, { name: 'Completed late', data: managerCompletion.map((item) => item.late) }]} type="bar" height={Math.max(300, managerCompletion.length * 65)} /></div>}
            </CardBody></Card></Col>
          </Row>
          <Card className="mb-4"><CardBody><div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-3"><div><h4 className="card-title mb-1">Monthly Department Task Report<InfoTooltip label="monthly department task report" text="Counts use the task creation month. Delayed tasks are unfinished and past their due date." /></h4></div><Link to="/users/hierarchy" className="btn btn-sm btn-outline-primary">View hierarchy</Link></div>{!directorDepartments.length ? <Alert variant="info" className="mb-0">No managers report to you yet.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0"><thead><tr><th>Department manager</th><th>Tasks</th><th>Completed</th><th>Pending</th><th>Ongoing</th><th>Delayed</th><th>Completion</th></tr></thead><tbody>{directorDepartments.map((item) => <tr key={item.department._id}><td><div className="fw-semibold">{item.department.name}</div><div className="text-muted fs-13">{item.department.email}</div></td><td>{item.tasks}</td><td><Badge bg={item.completed ? 'success' : 'light'} text={item.completed ? undefined : 'dark'}>{item.completed}</Badge></td><td><Badge bg={item.pending ? 'warning' : 'light'} text={item.pending ? 'dark' : 'dark'}>{item.pending}</Badge></td><td><Badge bg={item.ongoing ? 'primary' : 'light'} text={item.ongoing ? undefined : 'dark'}>{item.ongoing}</Badge></td><td><Badge bg={item.delayed ? 'danger' : 'success'}>{item.delayed}</Badge></td><td><Badge bg={item.progress === 100 ? 'success' : 'primary'}>{item.progress}%</Badge></td></tr>)}</tbody></Table></div>}</CardBody></Card>
          <Card className="mb-4">
            <CardBody>
              <div className="d-flex justify-content-between align-items-center mb-3">
                <div>
                  <h4 className="card-title mb-1">Critical Hierarchy Tasks</h4>
                </div>
                <Link to="/tasks/all" className="btn btn-sm btn-outline-primary">View task management</Link>
              </div>
              {!directorAllTasks.length ? (
                <Alert variant="info" className="mb-0">No critical-priority tasks are available under your hierarchy.</Alert>
              ) : (
                <div className="table-responsive">
                  <Table hover className="align-middle mb-0" style={{ minWidth: 860 }}>
                    <thead><tr><th>Task</th><th>Task Owner</th><th>Current Assignee</th><th>Status</th><th>Priority</th><th>Due</th></tr></thead>
                    <tbody>
                      {directorAllTasks.map((task) => (
                        <tr key={task._id}>
                          <td><Link to={`/tasks/${task._id}`} className="fw-semibold">{task.title || task._id}</Link></td>
                          <td>{personName(typeof taskOwner(task) === 'object' ? taskOwner(task) as TaskUser : undefined)}</td>
                          <td>{personName(typeof task.assignee === 'object' ? task.assignee : undefined)}</td>
                          <td><Badge bg={task.status === 'Done' ? 'success' : task.status === 'Blocked' ? 'danger' : 'primary'}>{taskStatusLabel(task.status)}</Badge></td>
                          <td><Badge bg={task.priority === 'Critical' ? 'danger' : task.priority === 'High' ? 'warning' : 'light'} text={task.priority === 'Critical' ? undefined : 'dark'}>{task.priority}</Badge></td>
                          <td>{task.dueDate ? dateTime(task.dueDate, timezone) : 'No date'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              )}
              <div className="d-flex align-items-center gap-2 mt-3"><Button size="sm" variant="outline-secondary" disabled={criticalPage <= 1 || loading} onClick={() => setCriticalPage(criticalPage - 1)}>Previous</Button><span>Page {criticalPage} · {taskSummary?.criticalTotal || 0} tasks</span><Button size="sm" variant="outline-secondary" disabled={loading || criticalPage * 20 >= (taskSummary?.criticalTotal || 0)} onClick={() => setCriticalPage(criticalPage + 1)}>Next</Button></div>
            </CardBody>
          </Card>
          <Row className="g-3"><Col xl={6}><Card className="h-100"><CardBody><h4 className="card-title mb-3">Escalations<InfoTooltip label="escalations" text="Blocked tasks or critical tasks past their deadline." /></h4>{!directorEscalations.length ? <Alert variant="success" className="mb-0">No escalations need attention.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0"><thead><tr><th>Task</th><th>Owner</th><th>Due</th></tr></thead><tbody>{directorEscalations.slice(0, 6).map((task) => <tr key={task._id}><td><Link to={`/tasks/${task._id}`} className="fw-semibold">{task.title || task._id}</Link><div className="text-muted fs-13">{task.status} · {task.priority}</div></td><td>{personName(typeof task.assignee === 'object' ? task.assignee : undefined)}</td><td>{task.dueDate ? dateTime(task.dueDate, timezone) : 'No date'}</td></tr>)}</tbody></Table></div>}</CardBody></Card></Col><Col xl={6}>{delayedMilestoneCard}</Col></Row>
          <Card className="mt-4"><CardBody><h4 className="card-title mb-3">Pending Decisions<InfoTooltip label="pending decisions" text="Open critical and high-priority tasks assigned directly to department managers." /></h4>{!directorPendingDecisions.length ? <Alert variant="success" className="mb-0">No pending manager decisions.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0"><thead><tr><th>Task</th><th>Manager</th><th>Priority</th><th>Due</th></tr></thead><tbody>{directorPendingDecisions.slice(0, 8).map((task) => <tr key={task._id}><td><Link to={`/tasks/${task._id}`} className="fw-semibold">{task.title || task._id}</Link><div className="text-muted fs-13">{task.status}</div></td><td>{personName(typeof task.assignee === 'object' ? task.assignee : undefined)}</td><td><Badge bg={task.priority === 'Critical' ? 'danger' : 'warning'} text={task.priority === 'High' ? 'dark' : undefined}>{task.priority}</Badge></td><td>{task.dueDate ? dateTime(task.dueDate, timezone) : 'No date'}</td></tr>)}</tbody></Table></div>}</CardBody></Card>
        </>}
      </>
    )
  }

  if (manager?.role !== 'manager') return (
    <>
      <PageBreadcrumb title="My Dashboard" subName="Dashboard" />
      <PageMetaData title="My Dashboard" />
      <DashboardReminders />
      {error && <Alert variant="danger">{error}</Alert>}
      {loading && !todos.length && !meetingSummary.upcoming.length ? <div className="text-center py-5"><Spinner className="spinner-border-sm me-2" tag="span" />Loading your dashboard...</div> : <>
        <Row className="g-3 mb-4">{activityStats.map((stat) => <Col key={stat.label} sm={6} xl><Link to={stat.path} className="text-decoration-none"><Card className="h-100"><CardBody className="p-3"><div className="text-muted fs-13">{stat.label}</div><h2 className="mb-0 mt-1"><Badge bg={stat.variant} text={stat.variant === 'warning' ? 'dark' : undefined}>{stat.value}</Badge></h2></CardBody></Card></Link></Col>)}</Row>
        <Row className="g-3 mb-4"><Col>{todoList(myTodos, 'No open todos assigned to you.')}</Col></Row>
        <Row className="g-3"><Col>{meetingTable('My Meetings', upcomingMeetings, 'No active meetings scheduled.', '/meetings?scope=upcoming')}</Col></Row>
        {manager?.role === 'team-lead' && <div className="mt-4">{monthlyReportTable('Team Member Activity', 'Tasks and meetings for every direct team member.', 'Team member')}</div>}
      </>}
    </>
  )

  const stats = [
    { label: 'Team Members', value: users.length, variant: 'primary' },
    { label: 'Open Tasks', value: groups.reduce((total, group) => total + group.open, 0), variant: 'warning' },
    { label: 'Overdue Tasks', value: teamReport.reduce((total, item) => total + item.overdue, 0), variant: 'danger' },
    { label: 'My Meetings', value: meetingSummary.upcomingTotal, variant: 'success' },
  ]
  const myCriticalTasks = taskSummary?.myCriticalTasks || []
  const myCompletionOptions: ApexOptions = {
    labels: ['Completed on time', 'Completed late'],
    colors: ['#22c55e', '#ef4444'],
    legend: { position: 'bottom' },
    dataLabels: { enabled: true, formatter: (value) => `${Math.round(Number(value))}%` },
    tooltip: { y: { formatter: (value) => `${value} task${Number(value) === 1 ? '' : 's'}` } },
  }

  return (
    <>
      <PageBreadcrumb title="Manager Dashboard" subName="Dashboard" />
      <PageMetaData title="Manager Dashboard" />
      <DashboardReminders />
      {error && <Alert variant="danger">{error}</Alert>}
      {loading && !users.length ? <div className="text-center py-5"><Spinner className="spinner-border-sm me-2" tag="span" />Loading manager dashboard...</div> : <>
        <Row className="g-3 mb-4">{stats.map((stat) => <Col key={stat.label} sm={6} xl><Card className="h-100"><CardBody className="p-3"><div className="text-muted fs-13">{stat.label}</div><h2 className="mb-0 mt-1"><Badge bg={stat.variant}>{stat.value}</Badge></h2></CardBody></Card></Col>)}</Row>
        <Row className="g-3 mb-4">
          <Col xl={6}><Card className="h-100"><CardBody>
            <div className="d-flex justify-content-between align-items-center gap-2 mb-3"><h4 className="card-title mb-0">My Projects</h4><Link to="/projects" className="btn btn-sm btn-outline-primary">View all projects</Link></div>
            {projectsLoading ? <p role="status">Loading projects…</p> : projectsError ? <Alert variant="danger">{projectsError}</Alert> : !projects.length ? <Alert variant="info" className="mb-0">No active projects available.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0"><thead><tr><th>Project</th><th>Project ID</th><th>Owner</th></tr></thead><tbody>{projects.slice(0, 6).map((project) => <tr key={project._id}><td>{project.name}</td><td><Link to={`/projects/${project._id}`}>{project.code}</Link></td><td>{project.owner?.name || '—'}</td></tr>)}</tbody></Table></div>}
          </CardBody></Card></Col>
          <Col xl={6}>{delayedMilestoneCard}</Col>
        </Row>
        <Card className="mb-4">
          <CardBody>
            <h4 className="card-title mb-3">My Completed Task Performance<InfoTooltip label="completed task performance" text="Your completed tasks assigned to you, on or before the deadline versus late. Tasks without a deadline or completion time are excluded." /></h4>
            {myCompletion.onTime + myCompletion.late ? <ReactApexChart options={myCompletionOptions} series={[myCompletion.onTime, myCompletion.late]} type="pie" height={300} /> : <Alert variant="info" className="mb-0">No completed tasks with a deadline and completion time are available yet.</Alert>}
          </CardBody>
        </Card>
        <Card className="mb-4">
          <CardBody>
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
              <div><h4 className="card-title mb-1">My Critical Tasks</h4></div>
              <Link to="/tasks/assigned-to-me" className="btn btn-sm btn-outline-primary">View my tasks</Link>
            </div>
            {!myCriticalTasks.length ? <Alert variant="info" className="mb-0">No critical-priority tasks are assigned to you.</Alert> : (
              <div className="table-responsive">
                <Table hover className="align-middle mb-0" style={{ minWidth: 860 }}>
                  <thead><tr><th>Task</th><th>Task Owner</th><th>Current Assignee</th><th>Status</th><th>Priority</th><th>Due</th></tr></thead>
                  <tbody>{myCriticalTasks.map((task) => (
                    <tr key={task._id}>
                      <td><Link to={`/tasks/${task._id}`} className="fw-semibold">{task.title || task._id}</Link></td>
                      <td>{personName(typeof taskOwner(task) === 'object' ? taskOwner(task) as TaskUser : undefined)}</td>
                      <td>{typeof task.assignee === 'object' && task.assignee ? personName(task.assignee) : manager?.name || 'Unassigned'}</td>
                      <td><Badge bg={task.status === 'Done' ? 'success' : task.status === 'Blocked' ? 'danger' : 'primary'}>{taskStatusLabel(task.status)}</Badge></td>
                      <td><Badge bg="danger">{task.priority}</Badge></td>
                      <td>{task.dueDate ? dateTime(task.dueDate, timezone) : 'No date'}</td>
                    </tr>
                  ))}</tbody>
                </Table>
              </div>
            )}
            <div className="d-flex align-items-center gap-2 mt-3"><Button size="sm" variant="outline-secondary" disabled={criticalPage <= 1 || loading} onClick={() => setCriticalPage(criticalPage - 1)}>Previous</Button><span>Page {criticalPage} · {taskSummary?.myCriticalTotal || 0} tasks</span><Button size="sm" variant="outline-secondary" disabled={loading || criticalPage * 20 >= (taskSummary?.myCriticalTotal || 0)} onClick={() => setCriticalPage(criticalPage + 1)}>Next</Button></div>
          </CardBody>
        </Card>
        <Row className="g-3 mb-4"><Col>{todoList(myTodos, 'No open todos assigned to you.')}</Col></Row>
        <Row className="g-3 mb-4"><Col>{meetingTable('My Meetings', upcomingMeetings, 'No active meetings scheduled.', '/meetings?scope=upcoming')}</Col></Row>
        {monthlyReportTable('Team Lead Activity', 'Tasks and meetings for every team lead and their members.', 'Team lead')}
        <Card className="mb-4"><CardBody><div className="d-flex justify-content-between align-items-center mb-3"><div><h4 className="card-title mb-1">Team Priority & Pendency<InfoTooltip label="team priority and pendency" text="Open critical and high-priority work by team." /></h4></div></div>{!teamPendency.length ? <Alert variant="info" className="mb-0">No teams have been added yet.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0" style={{ minWidth: 720 }}><thead><tr><th>Team Lead</th><th>Members</th><th>Critical</th><th>High</th><th>In Progress</th><th>Pending</th><th>Overdue</th></tr></thead><tbody>{teamPendency.map((team) => <tr key={team.teamLead._id}><td><div className="fw-semibold">{team.teamLead.name}</div><div className="text-muted fs-13">{team.teamLead.email}</div></td><td>{team.members}</td><td><Badge bg={team.critical ? 'danger' : 'success'}>{team.critical}</Badge></td><td><Badge bg={team.high ? 'warning' : 'success'} text={team.high ? 'dark' : undefined}>{team.high}</Badge></td><td>{team.inProgress}</td><td>{team.pending}</td><td><Badge bg={team.overdue ? 'danger' : 'success'}>{team.overdue}</Badge></td></tr>)}</tbody></Table></div>}</CardBody></Card>
        <Card className="mb-4"><CardBody><div className="d-flex justify-content-between align-items-center mb-3"><div><h4 className="card-title mb-1">Team Report<InfoTooltip label="team report" text="Task progress and meeting load for every team lead and member." /></h4></div><Badge bg="light" text="dark">{users.length} people</Badge></div>{!teamReport.length ? <Alert variant="info" className="mb-0">No team members have been added yet.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0" style={{ minWidth: 760 }}><thead><tr><th>Team Member</th><th>Role</th><th>Open</th><th>Done</th><th>Due Today</th><th>Overdue</th><th>Meetings</th></tr></thead><tbody>{teamReport.map((item) => <tr key={item.user._id}><td><div className="fw-semibold">{item.user.name}</div><div className="text-muted fs-13">{item.user.email}</div></td><td><Badge bg="light" text="dark">{item.user.role}</Badge></td><td>{item.open}</td><td>{item.done}</td><td><Badge bg={item.dueToday ? 'warning' : 'success'} text={item.dueToday ? 'dark' : undefined}>{item.dueToday}</Badge></td><td><Badge bg={item.overdue ? 'danger' : 'success'}>{item.overdue}</Badge></td><td>{item.todayMeetings} today · {item.upcomingMeetings} upcoming</td></tr>)}</tbody></Table></div>}</CardBody></Card>
      </>}
    </>
  )
}

export default ManagerDashboard
