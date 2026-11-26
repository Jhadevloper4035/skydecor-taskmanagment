import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'
import type { ApexOptions } from 'apexcharts'
import type { UserType } from '@/types/auth'
import { useEffect, useMemo, useState } from 'react'
import { Alert, Badge, Card, CardBody, Col, Form, Row, Table } from 'react-bootstrap'
import ReactApexChart from 'react-apexcharts'
import { Link } from 'react-router-dom'

type TaskUser = Pick<UserType, '_id' | 'name' | 'email' | 'role'>
type Task = { _id: string; title?: string; assignee?: string | TaskUser; createdBy?: string | TaskUser; status: string; priority: string; dueDate?: string; createdAt?: string; completedAt?: string }
type Meeting = { _id: string; title: string; organizer?: TaskUser; attendees?: TaskUser[]; startAt: string; durationMinutes: number; status: string; externalAttendee?: string }
type Todo = { _id: string; title: string; status: 'Pending' | 'In-Progress' | 'Completed'; priority: 'Low' | 'Medium' | 'High'; dueDate?: string }
type MonthlyReport = { person: TaskUser; members?: number; tasks: number; completedTasks: number; meetings: number }
type CompletionSummary = { onTime: number; late: number }

const activeMeeting = (meeting: Meeting) => ['SCHEDULED', 'RESCHEDULED'].includes(meeting.status)
const personId = (person?: string | TaskUser | null) => (person && typeof person === 'object' ? person._id : person || '')
const personName = (person?: TaskUser) => person?.name || 'Unassigned'
const dateKey = (value: string | Date, timezone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
const monthKey = (value: string | Date, timezone: string) => dateKey(value, timezone).slice(0, 7)
const dateTime = (value: string, timezone: string) => new Intl.DateTimeFormat(undefined, { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

const ManagerDashboard = () => {
  const token = useAuthStore((state) => state.token)
  const manager = useAuthStore((state) => state.user)
  const [users, setUsers] = useState<UserType[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [assignedTasks, setAssignedTasks] = useState<Task[]>([])
  const [myCompletion, setMyCompletion] = useState<CompletionSummary>({ onTime: 0, late: 0 })
  const [personalMeetings, setPersonalMeetings] = useState<Meeting[]>([])
  const [todos, setTodos] = useState<Todo[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const timezone = manager?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const [departmentReportMonth, setDepartmentReportMonth] = useState(() => monthKey(new Date(), timezone))

  useEffect(() => {
    if (!token) return
    setLoading(true)
    setError('')
    const requests = manager?.role === 'director'
      ? Promise.all([
        apiFetch<{ data: UserType[] }>('/users/hierarchy', { token }),
        apiFetch<{ data: Task[] }>('/tasks', { token }),
      ])
      : manager?.role === 'manager'
      ? Promise.all([
        apiFetch<{ data: UserType[] }>('/users', { token }),
        apiFetch<{ data: Task[] }>('/tasks', { token }),
        apiFetch<{ data: Task[] }>('/tasks?assignedTo=me&priority=Critical', { token }),
        apiFetch<{ data: CompletionSummary }>('/tasks/my-completion-summary', { token }),
        apiFetch<{ data: Meeting[] }>('/meetings', { token }),
        apiFetch<{ data: Todo[] }>('/todos', { token }),
      ])
      : manager?.role === 'team-lead'
        ? Promise.all([
          apiFetch<{ data: Task[] }>('/tasks', { token }),
          apiFetch<{ data: Todo[] }>('/todos', { token }),
          apiFetch<{ data: Meeting[] }>('/meetings', { token }),
          apiFetch<{ data: UserType[] }>('/users/hierarchy', { token }),
        ])
      : Promise.all([
        apiFetch<{ data: Todo[] }>('/todos', { token }),
        apiFetch<{ data: Meeting[] }>('/meetings', { token }),
      ])
    requests
      .then((responses) => {
        if (manager?.role === 'director') {
          const [userResponse, taskResponse] = responses as [{ data: UserType[] }, { data: Task[] }]
          setUsers(userResponse.data)
          setTasks(taskResponse.data)
          return
        }
        if (manager?.role === 'manager') {
          const [userResponse, taskResponse, assignedResponse, completionResponse, meetingResponse, todoResponse] = responses as [{ data: UserType[] }, { data: Task[] }, { data: Task[] }, { data: CompletionSummary }, { data: Meeting[] }, { data: Todo[] }]
          setUsers(userResponse.data)
          setTasks(taskResponse.data)
          setAssignedTasks(assignedResponse.data)
          setMyCompletion(completionResponse.data)
          setPersonalMeetings(meetingResponse.data)
          setTodos(todoResponse.data)
          return
        }
        if (manager?.role === 'team-lead') {
          const [taskResponse, todoResponse, meetingResponse, userResponse] = responses as [{ data: Task[] }, { data: Todo[] }, { data: Meeting[] }, { data: UserType[] }]
          setTasks(taskResponse.data)
          setTodos(todoResponse.data)
          setPersonalMeetings(meetingResponse.data)
          setUsers(userResponse.data)
          return
        }
        const [todoResponse, meetingResponse] = responses as [{ data: Todo[] }, { data: Meeting[] }]
        setTodos(todoResponse.data)
        setPersonalMeetings(meetingResponse.data)
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load the manager dashboard'))
      .finally(() => setLoading(false))
  }, [manager?.role, token])

  const today = dateKey(new Date(), timezone)
  const meetings = personalMeetings
  const openTasks = tasks.filter((task) => task.status !== 'Done')
  const myTodos = todos.filter((todo) => todo.status !== 'Completed')
  const todayTodos = myTodos.filter((todo) => todo.dueDate && dateKey(todo.dueDate, timezone) === today)
  const upcomingMeetings = personalMeetings.filter((meeting) => activeMeeting(meeting) && dateKey(meeting.startAt, timezone) >= today)
  const activityStats = [
    { label: 'My Todos Due Today', value: todayTodos.length, variant: 'secondary', path: '/apps/todo' },
    { label: 'Upcoming Meetings', value: upcomingMeetings.length, variant: 'success', path: '/meetings' },
  ]
  const teamReport = useMemo(() => users.map((user) => {
    const assignedTasks = tasks.filter((task) => personId(task.assignee) === user._id)
    const userMeetings = meetings.filter((meeting) => meeting.organizer?._id === user._id || meeting.attendees?.some((attendee) => attendee._id === user._id))
    return {
      user,
      open: assignedTasks.filter((task) => task.status !== 'Done').length,
      done: assignedTasks.filter((task) => task.status === 'Done').length,
      dueToday: assignedTasks.filter((task) => task.status !== 'Done' && task.dueDate && dateKey(task.dueDate, timezone) === today).length,
      overdue: assignedTasks.filter((task) => task.status !== 'Done' && task.dueDate && dateKey(task.dueDate, timezone) < today).length,
      todayMeetings: userMeetings.filter((meeting) => activeMeeting(meeting) && dateKey(meeting.startAt, timezone) === today).length,
      upcomingMeetings: userMeetings.filter((meeting) => activeMeeting(meeting) && dateKey(meeting.startAt, timezone) > today).length,
    }
  }), [meetings, tasks, timezone, today, users])
  const teamPendency = useMemo(() => users.filter((user) => user.role === 'team-lead').map((teamLead) => {
    const teamIds = [teamLead._id, ...users.filter((user) => user.manager === teamLead._id).map((user) => user._id)]
    const teamTasks = tasks.filter((task) => teamIds.includes(personId(task.assignee)))
    const open = teamTasks.filter((task) => task.status !== 'Done')
    return {
      teamLead,
      members: teamIds.length - 1,
      critical: open.filter((task) => task.priority === 'Critical').length,
      high: open.filter((task) => task.priority === 'High').length,
      inProgress: open.filter((task) => task.status === 'In Progress').length,
      pending: open.length,
      overdue: open.filter((task) => task.dueDate && dateKey(task.dueDate, timezone) < today).length,
    }
  }), [tasks, timezone, today, users])
  const monthlyReports = useMemo<MonthlyReport[]>(() => {
    if (!manager || !['manager', 'team-lead'].includes(manager.role)) return []

    const people = manager.role === 'manager'
      ? users.filter((user) => user.role === 'team-lead')
      : users.filter((user) => user.manager === manager._id)

    return people.map((person) => {
      const teamIds = manager.role === 'manager'
        ? [person._id, ...users.filter((user) => user.manager === person._id).map((user) => user._id)]
        : [person._id]
      const belongsToTeam = (user?: string | TaskUser) => teamIds.includes(personId(user))
      return {
        person,
        members: manager.role === 'manager' ? teamIds.length - 1 : undefined,
        tasks: tasks.filter((task) => belongsToTeam(task.assignee)).length,
        completedTasks: tasks.filter((task) => belongsToTeam(task.assignee) && task.status === 'Done').length,
        meetings: meetings.filter((meeting) => teamIds.includes(meeting.organizer?._id || '') || meeting.attendees?.some((attendee) => teamIds.includes(attendee._id))).length,
      }
    })
  }, [manager, meetings, tasks, timezone, users])

  const directorDepartments = useMemo(() => {
    if (manager?.role !== 'director') return []
    return users
      .filter((user) => user.role === 'manager' && (user.manager === manager._id || user.additionalDirectors?.includes(manager._id)))
      .map((department) => {
        const teamLeads = users.filter((user) => user.manager === department._id)
        const members = users.filter((user) => teamLeads.some((teamLead) => teamLead._id === user.manager))
        const teamIds = [department._id, ...teamLeads.map((teamLead) => teamLead._id), ...members.map((member) => member._id)]
        const departmentTasks = tasks.filter((task) => teamIds.includes(personId(task.assignee)))
        const monthlyTasks = departmentTasks.filter((task) => task.createdAt && monthKey(task.createdAt, timezone) === departmentReportMonth)
        const completed = monthlyTasks.filter((task) => task.status === 'Done').length
        const ongoing = monthlyTasks.filter((task) => ['In Progress', 'Review', 'Testing'].includes(task.status))
        const delayed = monthlyTasks.filter((task) => task.status !== 'Done' && task.dueDate && dateKey(task.dueDate, timezone) < today)
        const pending = monthlyTasks.filter((task) => task.status !== 'Done' && !ongoing.includes(task) && !delayed.includes(task))
        return {
          department,
          tasks: monthlyTasks.length,
          completed,
          pending: pending.length,
          ongoing: ongoing.length,
          delayed: delayed.length,
          progress: monthlyTasks.length ? Math.round((completed / monthlyTasks.length) * 100) : 0,
        }
      })
  }, [departmentReportMonth, manager, tasks, timezone, today, users])

  const directorOpenTasks = useMemo(() => tasks.filter((task) => task.status !== 'Done'), [tasks])
  const directorEscalations = useMemo(
    () => directorOpenTasks.filter((task) => task.status === 'Blocked' || (task.priority === 'Critical' && task.dueDate && dateKey(task.dueDate, timezone) < today)),
    [directorOpenTasks, timezone, today],
  )
  const directorMilestones = useMemo(
    () => directorOpenTasks.filter((task) => task.dueDate && dateKey(task.dueDate, timezone) >= today).sort((a, b) => new Date(a.dueDate || 0).getTime() - new Date(b.dueDate || 0).getTime()).slice(0, 6),
    [directorOpenTasks, timezone, today],
  )
  const directorPendingDecisions = useMemo(
    () => directorOpenTasks.filter((task) => task.assignee && typeof task.assignee === 'object' && task.assignee.role === 'manager' && ['Critical', 'High'].includes(task.priority)),
    [directorOpenTasks],
  )
  const directorAllTasks = useMemo(
    () => tasks
      .filter((task) => task.priority === 'Critical')
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()),
    [tasks],
  )

  const meetingTable = (title: string, items: Meeting[], emptyText: string, path: string) => (
    <Card className="h-100">
      <CardBody>
        <div className="d-flex justify-content-between align-items-center mb-3"><div><h4 className="card-title mb-1">{title}</h4><div className="text-muted">{items.length} active</div></div><Link to={path} className="btn btn-sm btn-outline-primary">View all</Link></div>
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
    <Card className="mb-4"><CardBody><div className="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-3"><div><h4 className="card-title mb-1">{title}</h4><div className="text-muted">{description}</div></div></div>{!monthlyReports.length ? <Alert variant="info" className="mb-0">No team activity is available.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0" style={{ minWidth: 760 }}><thead><tr><th>{personLabel}</th>{manager?.role === 'manager' && <th>Members</th>}<th>Tasks assigned</th><th>Tasks completed</th><th>Meetings</th></tr></thead><tbody>{monthlyReports.map((report) => <tr key={report.person._id}><td><div className="fw-semibold">{report.person.name}</div><div className="text-muted fs-13">{report.person.email}</div></td>{manager?.role === 'manager' && <td>{report.members}</td>}<td>{report.tasks}</td><td><Badge bg={report.completedTasks ? 'success' : 'light'} text={report.completedTasks ? undefined : 'dark'}>{report.completedTasks}</Badge></td><td>{report.meetings}</td></tr>)}</tbody></Table></div>}</CardBody></Card>
  )

  if (manager?.role === 'director') {
    const completedThisMonth = tasks.filter((task) => {
      if (task.status !== 'Done' || !task.dueDate || !task.completedAt) return false
      const dueAt = Date.parse(task.dueDate)
      const completedAt = Date.parse(task.completedAt)
      return Number.isFinite(dueAt) && Number.isFinite(completedAt) && monthKey(new Date(completedAt), timezone) === departmentReportMonth
    })
    const reportingManagers = users.filter((user) => user.role === 'manager' && (
      user.reportingTo !== undefined
        ? user.reportingTo?.includes(manager._id)
        : user.manager === manager._id || user.additionalDirectors?.includes(manager._id)
    ))
    const managerCompletion = reportingManagers.map((person) => {
      const assigned = completedThisMonth.filter((task) => personId(task.assignee) === person._id)
      const onTime = assigned.filter((task) => Date.parse(task.completedAt!) <= Date.parse(task.dueDate!)).length
      return { person, onTime, late: assigned.length - onTime }
    })
    const monthlyTaskCount = directorDepartments.reduce((total, department) => total + department.tasks, 0)
    const completed = directorDepartments.reduce((total, department) => total + department.completed, 0)
    const pending = directorDepartments.reduce((total, department) => total + department.pending, 0)
    const ongoing = directorDepartments.reduce((total, department) => total + department.ongoing, 0)
    const delayed = directorDepartments.reduce((total, department) => total + department.delayed, 0)
    const progress = monthlyTaskCount ? Math.round((completed / monthlyTaskCount) * 100) : 0
    const completionPerformance = completedThisMonth.reduce(
      (counts, task) => {
        const dueAt = Date.parse(task.dueDate!)
        const completedAt = Date.parse(task.completedAt!)

        if (completedAt <= dueAt) counts.onTime += 1
        else counts.delayed += 1
        return counts
      },
      { onTime: 0, delayed: 0 },
    )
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
      { label: 'Escalations', value: directorEscalations.length, note: 'Blocked or critical overdue', variant: directorEscalations.length ? 'danger' : 'success' },
      { label: 'Pending Decisions', value: directorPendingDecisions.length, note: 'High-priority manager tasks', variant: directorPendingDecisions.length ? 'warning' : 'success' },
    ]

    return (
      <>
        <PageBreadcrumb title="Director Dashboard" subName="Dashboard" />
        <PageMetaData title="Director Dashboard" />
        <div className="text-muted mb-4">Progress, delayed work, escalations and pending decisions across your reporting hierarchy.</div>
        {error && <Alert variant="danger">{error}</Alert>}
        {loading && !users.length ? <div className="text-center py-5"><Spinner className="spinner-border-sm me-2" tag="span" />Loading director dashboard...</div> : <>
          <Row className="g-3 mb-3">{summary.slice(0, 4).map((stat) => <Col key={stat.label} sm={6} xl={3}><Card className="h-100"><CardBody className="p-3"><div className="text-muted fs-13">{stat.label}</div><h2 className="mb-1 mt-1"><Badge bg={stat.variant} text={stat.variant === 'warning' ? 'dark' : undefined}>{stat.value}</Badge></h2><div className="text-muted fs-13">{stat.note}</div></CardBody></Card></Col>)}</Row>
          <Row className="g-3 mb-4">{summary.slice(4).map((stat) => <Col key={stat.label} sm={6} xl={4}><Card className="h-100"><CardBody className="p-3"><div className="text-muted fs-13">{stat.label}</div><h2 className="mb-1 mt-1"><Badge bg={stat.variant} text={stat.variant === 'warning' ? 'dark' : undefined}>{stat.value}</Badge></h2><div className="text-muted fs-13">{stat.note}</div></CardBody></Card></Col>)}</Row>
          <div className="d-flex justify-content-end mb-3"><Form.Group controlId="director-report-month"><Form.Label className="small text-muted mb-1">Report month</Form.Label><Form.Control type="month" value={departmentReportMonth} onChange={(event) => setDepartmentReportMonth(event.target.value)} /></Form.Group></div>
          <Row className="g-3 mb-4">
            <Col xl={6}><Card className="h-100"><CardBody>
              <h4 className="card-title mb-1">Completed Task Performance</h4>
              <div className="text-muted mb-3">On-time versus late completions across your hierarchy for the selected completion month.</div>
              {completionPerformance.onTime + completionPerformance.delayed ? <ReactApexChart options={completionChartOptions} series={[completionPerformance.onTime, completionPerformance.delayed]} type="pie" height={300} /> : <Alert variant="info" className="mb-0">No completed tasks with both a deadline and completion time are available for this month.</Alert>}
            </CardBody></Card></Col>
            <Col xl={6}><Card className="h-100"><CardBody>
              <h4 className="card-title mb-1">Reporting Managers’ Task Completion</h4>
              <div className="text-muted mb-3">Tasks assigned directly to each reporting manager and completed in the selected month. Tasks without a deadline or completion time are excluded.</div>
              {!managerCompletion.length ? <Alert variant="info" className="mb-0">No managers report to you yet.</Alert> : !managerCompletion.some((item) => item.onTime + item.late) ? <Alert variant="info" className="mb-0">No reporting managers completed tasks with a deadline this month.</Alert> : <div style={{ maxHeight: 460, overflowY: 'auto' }}><ReactApexChart options={managerChartOptions} series={[{ name: 'Completed on time', data: managerCompletion.map((item) => item.onTime) }, { name: 'Completed late', data: managerCompletion.map((item) => item.late) }]} type="bar" height={Math.max(300, managerCompletion.length * 65)} /></div>}
            </CardBody></Card></Col>
          </Row>
          <Card className="mb-4"><CardBody><div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-3"><div><h4 className="card-title mb-1">Monthly Department Task Report</h4><div className="text-muted">Counts use the task creation month. Delayed tasks are unfinished and past their due date.</div></div><Link to="/users/hierarchy" className="btn btn-sm btn-outline-primary">View hierarchy</Link></div>{!directorDepartments.length ? <Alert variant="info" className="mb-0">No managers report to you yet.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0"><thead><tr><th>Department manager</th><th>Tasks</th><th>Completed</th><th>Pending</th><th>Ongoing</th><th>Delayed</th><th>Completion</th></tr></thead><tbody>{directorDepartments.map((item) => <tr key={item.department._id}><td><div className="fw-semibold">{item.department.name}</div><div className="text-muted fs-13">{item.department.email}</div></td><td>{item.tasks}</td><td><Badge bg={item.completed ? 'success' : 'light'} text={item.completed ? undefined : 'dark'}>{item.completed}</Badge></td><td><Badge bg={item.pending ? 'warning' : 'light'} text={item.pending ? 'dark' : 'dark'}>{item.pending}</Badge></td><td><Badge bg={item.ongoing ? 'primary' : 'light'} text={item.ongoing ? undefined : 'dark'}>{item.ongoing}</Badge></td><td><Badge bg={item.delayed ? 'danger' : 'success'}>{item.delayed}</Badge></td><td><Badge bg={item.progress === 100 ? 'success' : 'primary'}>{item.progress}%</Badge></td></tr>)}</tbody></Table></div>}</CardBody></Card>
          <Card className="mb-4">
            <CardBody>
              <div className="d-flex justify-content-between align-items-center mb-3">
                <div>
                  <h4 className="card-title mb-1">Critical Hierarchy Tasks</h4>
                  <div className="text-muted">Critical-priority tasks across your reporting hierarchy.</div>
                </div>
                <Link to="/tasks/all" className="btn btn-sm btn-outline-primary">View task management</Link>
              </div>
              {!directorAllTasks.length ? (
                <Alert variant="info" className="mb-0">No critical-priority tasks are available under your hierarchy.</Alert>
              ) : (
                <div className="table-responsive">
                  <Table hover className="align-middle mb-0" style={{ minWidth: 860 }}>
                    <thead><tr><th>Task</th><th>Created by</th><th>Assignee</th><th>Status</th><th>Priority</th><th>Due</th></tr></thead>
                    <tbody>
                      {directorAllTasks.map((task) => (
                        <tr key={task._id}>
                          <td><Link to={`/tasks/${task._id}`} className="fw-semibold">{task.title || task._id}</Link></td>
                          <td>{personName(typeof task.createdBy === 'object' ? task.createdBy : undefined)}</td>
                          <td>{personName(typeof task.assignee === 'object' ? task.assignee : undefined)}</td>
                          <td><Badge bg={task.status === 'Done' ? 'success' : task.status === 'Blocked' ? 'danger' : 'primary'}>{task.status}</Badge></td>
                          <td><Badge bg={task.priority === 'Critical' ? 'danger' : task.priority === 'High' ? 'warning' : 'light'} text={task.priority === 'Critical' ? undefined : 'dark'}>{task.priority}</Badge></td>
                          <td>{task.dueDate ? dateTime(task.dueDate, timezone) : 'No date'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              )}
            </CardBody>
          </Card>
          <Row className="g-3"><Col xl={6}><Card className="h-100"><CardBody><h4 className="card-title mb-1">Escalations</h4><div className="text-muted mb-3">Blocked tasks or critical work already past its deadline.</div>{!directorEscalations.length ? <Alert variant="success" className="mb-0">No escalations need attention.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0"><thead><tr><th>Task</th><th>Owner</th><th>Due</th></tr></thead><tbody>{directorEscalations.slice(0, 6).map((task) => <tr key={task._id}><td><Link to={`/tasks/${task._id}`} className="fw-semibold">{task.title || task._id}</Link><div className="text-muted fs-13">{task.status} · {task.priority}</div></td><td>{personName(typeof task.assignee === 'object' ? task.assignee : undefined)}</td><td>{task.dueDate ? dateTime(task.dueDate, timezone) : 'No date'}</td></tr>)}</tbody></Table></div>}</CardBody></Card></Col><Col xl={6}><Card className="h-100"><CardBody><h4 className="card-title mb-1">Milestones</h4><div className="text-muted mb-3">Next open task deadlines across your reporting hierarchy.</div>{!directorMilestones.length ? <Alert variant="info" className="mb-0">No upcoming milestones.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0"><thead><tr><th>Task</th><th>Owner</th><th>Due</th></tr></thead><tbody>{directorMilestones.map((task) => <tr key={task._id}><td><Link to={`/tasks/${task._id}`} className="fw-semibold">{task.title || task._id}</Link><div className="text-muted fs-13">{task.status} · {task.priority}</div></td><td>{personName(typeof task.assignee === 'object' ? task.assignee : undefined)}</td><td>{task.dueDate ? dateTime(task.dueDate, timezone) : 'No date'}</td></tr>)}</tbody></Table></div>}</CardBody></Card></Col></Row>
          <Card className="mt-4"><CardBody><h4 className="card-title mb-1">Pending Decisions</h4><div className="text-muted mb-3">Open critical and high-priority tasks assigned directly to department managers.</div>{!directorPendingDecisions.length ? <Alert variant="success" className="mb-0">No pending manager decisions.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0"><thead><tr><th>Task</th><th>Manager</th><th>Priority</th><th>Due</th></tr></thead><tbody>{directorPendingDecisions.slice(0, 8).map((task) => <tr key={task._id}><td><Link to={`/tasks/${task._id}`} className="fw-semibold">{task.title || task._id}</Link><div className="text-muted fs-13">{task.status}</div></td><td>{personName(typeof task.assignee === 'object' ? task.assignee : undefined)}</td><td><Badge bg={task.priority === 'Critical' ? 'danger' : 'warning'} text={task.priority === 'High' ? 'dark' : undefined}>{task.priority}</Badge></td><td>{task.dueDate ? dateTime(task.dueDate, timezone) : 'No date'}</td></tr>)}</tbody></Table></div>}</CardBody></Card>
        </>}
      </>
    )
  }

  if (manager?.role !== 'manager') return (
    <>
      <PageBreadcrumb title="My Dashboard" subName="Dashboard" />
      <PageMetaData title="My Dashboard" />
      <div className="text-muted mb-4">Your personal todos and meetings.</div>
      {error && <Alert variant="danger">{error}</Alert>}
      {loading && !todos.length && !meetings.length ? <div className="text-center py-5"><Spinner className="spinner-border-sm me-2" tag="span" />Loading your dashboard...</div> : <>
        <Row className="g-3 mb-4">{activityStats.map((stat) => <Col key={stat.label} sm={6} xl><Link to={stat.path} className="text-decoration-none"><Card className="h-100"><CardBody className="p-3"><div className="text-muted fs-13">{stat.label}</div><h2 className="mb-0 mt-1"><Badge bg={stat.variant} text={stat.variant === 'warning' ? 'dark' : undefined}>{stat.value}</Badge></h2></CardBody></Card></Link></Col>)}</Row>
        <Row className="g-3 mb-4"><Col>{todoList(myTodos, 'No open todos assigned to you.')}</Col></Row>
        <Row className="g-3"><Col>{meetingTable('My Meetings', upcomingMeetings, 'No active meetings scheduled.', '/meetings')}</Col></Row>
        {manager?.role === 'team-lead' && <div className="mt-4">{monthlyReportTable('Team Member Activity', 'Tasks and meetings for every direct team member.', 'Team member')}</div>}
      </>}
    </>
  )

  const stats = [
    { label: 'Team Members', value: users.length, variant: 'primary' },
    { label: 'Open Tasks', value: openTasks.length, variant: 'warning' },
    { label: 'Overdue Tasks', value: teamReport.reduce((total, item) => total + item.overdue, 0), variant: 'danger' },
    { label: 'My Meetings', value: upcomingMeetings.length, variant: 'success' },
  ]
  const myCriticalTasks = assignedTasks
    .filter((task) => task.priority === 'Critical' && personId(task.assignee) === manager?._id)
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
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
      <div className="text-muted mb-4">Your team’s task progress and meetings.</div>
      {error && <Alert variant="danger">{error}</Alert>}
      {loading && !users.length ? <div className="text-center py-5"><Spinner className="spinner-border-sm me-2" tag="span" />Loading manager dashboard...</div> : <>
        <Row className="g-3 mb-4">{stats.map((stat) => <Col key={stat.label} sm={6} xl><Card className="h-100"><CardBody className="p-3"><div className="text-muted fs-13">{stat.label}</div><h2 className="mb-0 mt-1"><Badge bg={stat.variant}>{stat.value}</Badge></h2></CardBody></Card></Col>)}</Row>
        <Card className="mb-4">
          <CardBody>
            <h4 className="card-title mb-1">My Completed Task Performance</h4>
            <div className="text-muted mb-3">Your completed tasks assigned to you, on or before the deadline versus late. Tasks without a deadline or completion time are excluded.</div>
            {myCompletion.onTime + myCompletion.late ? <ReactApexChart options={myCompletionOptions} series={[myCompletion.onTime, myCompletion.late]} type="pie" height={300} /> : <Alert variant="info" className="mb-0">No completed tasks with a deadline and completion time are available yet.</Alert>}
          </CardBody>
        </Card>
        <Card className="mb-4">
          <CardBody>
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
              <div><h4 className="card-title mb-1">My Critical Tasks</h4><div className="text-muted">Critical-priority tasks assigned directly to you.</div></div>
              <Link to="/tasks/assigned-to-me" className="btn btn-sm btn-outline-primary">View my tasks</Link>
            </div>
            {!myCriticalTasks.length ? <Alert variant="info" className="mb-0">No critical-priority tasks are assigned to you.</Alert> : (
              <div className="table-responsive">
                <Table hover className="align-middle mb-0" style={{ minWidth: 860 }}>
                  <thead><tr><th>Task</th><th>Created by</th><th>Assignee</th><th>Status</th><th>Priority</th><th>Due</th></tr></thead>
                  <tbody>{myCriticalTasks.map((task) => (
                    <tr key={task._id}>
                      <td><Link to={`/tasks/${task._id}`} className="fw-semibold">{task.title || task._id}</Link></td>
                      <td>{personName(typeof task.createdBy === 'object' ? task.createdBy : undefined)}</td>
                      <td>{typeof task.assignee === 'object' && task.assignee ? personName(task.assignee) : manager?.name || 'Unassigned'}</td>
                      <td><Badge bg={task.status === 'Done' ? 'success' : task.status === 'Blocked' ? 'danger' : 'primary'}>{task.status}</Badge></td>
                      <td><Badge bg="danger">{task.priority}</Badge></td>
                      <td>{task.dueDate ? dateTime(task.dueDate, timezone) : 'No date'}</td>
                    </tr>
                  ))}</tbody>
                </Table>
              </div>
            )}
          </CardBody>
        </Card>
        <Row className="g-3 mb-4"><Col>{todoList(myTodos, 'No open todos assigned to you.')}</Col></Row>
        <Row className="g-3 mb-4"><Col>{meetingTable('My Meetings', upcomingMeetings, 'No active meetings scheduled.', '/meetings')}</Col></Row>
        {monthlyReportTable('Team Lead Activity', 'Tasks and meetings for every team lead and their members.', 'Team lead')}
        <Card className="mb-4"><CardBody><div className="d-flex justify-content-between align-items-center mb-3"><div><h4 className="card-title mb-1">Team Priority & Pendency</h4><div className="text-muted">Open critical and high-priority work by team.</div></div></div>{!teamPendency.length ? <Alert variant="info" className="mb-0">No teams have been added yet.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0" style={{ minWidth: 720 }}><thead><tr><th>Team Lead</th><th>Members</th><th>Critical</th><th>High</th><th>In Progress</th><th>Pending</th><th>Overdue</th></tr></thead><tbody>{teamPendency.map((team) => <tr key={team.teamLead._id}><td><div className="fw-semibold">{team.teamLead.name}</div><div className="text-muted fs-13">{team.teamLead.email}</div></td><td>{team.members}</td><td><Badge bg={team.critical ? 'danger' : 'success'}>{team.critical}</Badge></td><td><Badge bg={team.high ? 'warning' : 'success'} text={team.high ? 'dark' : undefined}>{team.high}</Badge></td><td>{team.inProgress}</td><td>{team.pending}</td><td><Badge bg={team.overdue ? 'danger' : 'success'}>{team.overdue}</Badge></td></tr>)}</tbody></Table></div>}</CardBody></Card>
        <Card className="mb-4"><CardBody><div className="d-flex justify-content-between align-items-center mb-3"><div><h4 className="card-title mb-1">Team Report</h4><div className="text-muted">Task progress and meeting load for every team lead and member.</div></div><Badge bg="light" text="dark">{users.length} people</Badge></div>{!teamReport.length ? <Alert variant="info" className="mb-0">No team members have been added yet.</Alert> : <div className="table-responsive"><Table hover className="align-middle mb-0" style={{ minWidth: 760 }}><thead><tr><th>Team Member</th><th>Role</th><th>Open</th><th>Done</th><th>Due Today</th><th>Overdue</th><th>Meetings</th></tr></thead><tbody>{teamReport.map((item) => <tr key={item.user._id}><td><div className="fw-semibold">{item.user.name}</div><div className="text-muted fs-13">{item.user.email}</div></td><td><Badge bg="light" text="dark">{item.user.role}</Badge></td><td>{item.open}</td><td>{item.done}</td><td><Badge bg={item.dueToday ? 'warning' : 'success'} text={item.dueToday ? 'dark' : undefined}>{item.dueToday}</Badge></td><td><Badge bg={item.overdue ? 'danger' : 'success'}>{item.overdue}</Badge></td><td>{item.todayMeetings} today · {item.upcomingMeetings} upcoming</td></tr>)}</tbody></Table></div>}</CardBody></Card>
      </>}
    </>
  )
}

export default ManagerDashboard
