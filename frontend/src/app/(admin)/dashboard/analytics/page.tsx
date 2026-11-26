import { useEffect, useMemo, useState } from 'react'
import { Alert, Badge, Card, CardBody, Col, ProgressBar, Row, Table } from 'react-bootstrap'
import { Link } from 'react-router-dom'

import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'
import type { ApexOptions } from 'apexcharts'
import type { UserType } from '@/types/auth'
import ReactApexChart from 'react-apexcharts'

type TaskUser = Pick<UserType, '_id' | 'name' | 'email' | 'role' | 'status'>
type Task = {
  _id: string
  ticketNumber?: string
  title: string
  assignee?: string | TaskUser
  status: string
  priority: string
  dueDate?: string
  createdAt?: string
  completedAt?: string
  projectEpic?: string
}

const taskStatuses = ['Backlog', 'To Do', 'In Progress', 'Review', 'Testing', 'Blocked', 'Done']
const personId = (person?: string | TaskUser | null) => (person && typeof person === 'object' ? person._id : person || '')
const personRole = (person?: string | TaskUser | null) => (person && typeof person === 'object' ? person.role : 'unassigned')
const dayKey = (value: string | Date) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
const isToday = (value?: string) => Boolean(value && dayKey(value) === dayKey(new Date()))
const isOverdue = (task: Task) => Boolean(task.dueDate && task.status !== 'Done' && new Date(task.dueDate).getTime() < Date.now() && !isToday(task.dueDate))
const statusColor = (status: string) => (status === 'Done' ? 'success' : status === 'Blocked' ? 'danger' : ['In Progress', 'Review', 'Testing'].includes(status) ? 'warning' : 'primary')

const AdminDashboard = () => {
  const token = useAuthStore((state) => state.token)
  const role = useAuthStore((state) => state.user?.role)
  const [tasks, setTasks] = useState<Task[]>([])
  const [users, setUsers] = useState<TaskUser[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token) return

    setLoading(true)
    setError('')
    Promise.all([
      apiFetch<{ data: Task[] }>('/tasks', { token }),
      apiFetch<{ data: TaskUser[] }>('/tasks/assignees', { token }),
    ])
      .then(([taskRes, userRes]) => {
        setTasks(Array.isArray(taskRes.data) ? taskRes.data : [])
        setUsers(Array.isArray(userRes.data) ? userRes.data : [])
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load task dashboard'))
      .finally(() => setLoading(false))
  }, [token])

  const openTasks = tasks.filter((task) => task.status !== 'Done')
  const overdueTasks = openTasks.filter(isOverdue)
  const dueTodayTasks = openTasks.filter((task) => isToday(task.dueDate))
  const blockedTasks = openTasks.filter((task) => task.status === 'Blocked')
  const doneTasks = tasks.filter((task) => task.status === 'Done')
  const completion = tasks.length ? Math.round((doneTasks.length / tasks.length) * 100) : 0
  const completionPerformance = tasks.reduce(
    (counts, task) => {
      if (task.status !== 'Done' || !task.dueDate || !task.completedAt) return counts

      const dueAt = Date.parse(task.dueDate)
      const completedAt = Date.parse(task.completedAt)
      if (!Number.isFinite(dueAt) || !Number.isFinite(completedAt)) return counts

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

  const priorityTasks = useMemo(
    () =>
      [...openTasks]
        .sort((a, b) => {
          const priority = Number(b.priority === 'Critical') - Number(a.priority === 'Critical') || Number(b.priority === 'High') - Number(a.priority === 'High')
          return priority || new Date(a.dueDate || a.createdAt || 0).getTime() - new Date(b.dueDate || b.createdAt || 0).getTime()
        })
        .slice(0, 8),
    [openTasks],
  )

  const workload = users.map((user) => {
    const assigned = tasks.filter((task) => personId(task.assignee) === user._id)
    const open = assigned.filter((task) => task.status !== 'Done')
    return { user, total: assigned.length, open: open.length, pending: open.filter((task) => task.status === 'To Do').length, overdue: open.filter(isOverdue).length }
  })

  const groupWorkload = [...new Set(users.map((user) => user.role).filter(Boolean))]
    .sort()
    .map((group) => {
      const assigned = tasks.filter((task) => personRole(task.assignee) === group)
      const open = assigned.filter((task) => task.status !== 'Done')
      return {
        group,
        members: users.filter((user) => user.role === group).length,
        total: assigned.length,
        open: open.length,
        pending: open.filter((task) => task.status === 'To Do').length,
        overdue: open.filter(isOverdue).length,
      }
    })

  const stats = [
    { label: 'Open Tasks', value: openTasks.length, note: 'Active work', bg: 'primary' },
    { label: 'Due Today', value: dueTodayTasks.length, note: 'Today', bg: 'warning' },
    { label: 'Exceeded Deadline', value: overdueTasks.length, note: 'Needs action', bg: overdueTasks.length ? 'danger' : 'success' },
    { label: 'Blocked', value: blockedTasks.length, note: 'Unblock', bg: blockedTasks.length ? 'danger' : 'success' },
    { label: 'Completed', value: doneTasks.length, note: `${completion}% done`, bg: 'success' },
    { label: 'Assignees', value: users.length, note: 'Active team', bg: 'secondary' },
  ]

  return (
    <>
      <PageBreadcrumb title="Admin Dashboard" subName="Task Management" />
      <PageMetaData title="Admin Dashboard" />

      <div className="d-flex justify-content-between align-items-center gap-3 flex-wrap mb-4">
        <div className="text-muted">Team task overview for ownership, priority, deadlines, and blockers.</div>
        <div className="d-flex gap-2 flex-wrap ms-auto">
          {role !== 'admin' && <Link to="/tasks/create" className="btn btn-primary text-nowrap">Create Task</Link>}
          <Link to="/tasks/exceeded-deadline" className="btn btn-outline-danger text-nowrap">Exceeded Deadline</Link>
          <Link to="/tasks/all" className="btn btn-outline-primary text-nowrap">All Tasks</Link>
        </div>
      </div>

      {error && <Alert variant="danger">{error}</Alert>}
      {loading && !tasks.length ? (
        <div className="text-center py-5">
          <Spinner className="spinner-border-sm me-2" tag="span" />
          <span className="text-muted">Loading task dashboard...</span>
        </div>
      ) : null}

      <Row className="g-3 mb-4">
        {stats.map((item) => (
          <Col md={6} xl={4} xxl={2} key={item.label}>
            <Card className="h-100">
              <CardBody className="p-3">
                <div className="d-flex justify-content-between align-items-start gap-3">
                  <div>
                    <div className="text-muted fs-13 mb-2">{item.label}</div>
                    <h2 className="mb-0">{item.value}</h2>
                  </div>
                  <Badge className="text-nowrap mt-1" bg={item.bg} text={item.bg === 'warning' ? 'dark' : undefined}>{item.note}</Badge>
                </div>
              </CardBody>
            </Card>
          </Col>
        ))}
      </Row>

      <Row className="g-3 mb-4">
        <Col xl={7}>
          <Card className="h-100">
            <CardBody>
              <h4 className="card-title mb-1">Priority Tasks</h4>
              <div className="text-muted mb-3">Critical, high-priority, blocked, and soonest-due work.</div>
              {!priorityTasks.length ? <Alert variant="info" className="mb-0">No open tasks.</Alert> : (
                <div style={{ maxHeight: 420, overflowX: 'hidden', overflowY: 'auto' }}>
                  <Table hover className="align-middle mb-0" style={{ tableLayout: 'fixed', width: '100%' }}>
                    <thead>
                      <tr>
                        <th style={{ position: 'sticky', top: 0, zIndex: 1, backgroundColor: 'var(--bs-card-bg)' }}>Task Details</th>
                        <th className="text-end" style={{ position: 'sticky', top: 0, zIndex: 1, width: '8.5rem', backgroundColor: 'var(--bs-card-bg)' }}>View Task</th>
                      </tr>
                    </thead>
                    <tbody>
                      {priorityTasks.map((task) => (
                        <tr key={task._id}>
                          <td className="text-break">
                            <div className="fw-semibold">{task.title}</div>
                            <div className="text-muted fs-13">{task.ticketNumber || 'No ticket'} · {task.projectEpic || 'No project'}</div>
                          </td>
                          <td className="text-end" style={{ width: '8.5rem' }}><Link to={`/tasks/${task._id}`} className="btn btn-sm btn-outline-primary text-nowrap">View Task</Link></td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              )}
            </CardBody>
          </Card>
        </Col>

        <Col xl={5}>
          <Card className="h-100">
            <CardBody>
              <h4 className="card-title mb-1">Status Flow</h4>
              <div className="text-muted mb-3">Current work by task status.</div>
              {taskStatuses.map((status) => {
                const count = tasks.filter((task) => task.status === status).length
                const percent = tasks.length ? Math.round((count / tasks.length) * 100) : 0
                return (
                  <div className="mb-3" key={status}>
                    <div className="d-flex justify-content-between mb-1">
                      <span className="fw-medium">{status}</span>
                      <span className="text-muted">{count}</span>
                    </div>
                    <ProgressBar now={percent} variant={statusColor(status)} style={{ height: 8 }} />
                  </div>
                )
              })}
            </CardBody>
          </Card>
        </Col>
      </Row>

      <Card className="mb-4">
        <CardBody>
          <h4 className="card-title mb-1">Completed Task Performance</h4>
          <div className="text-muted mb-3">Completed on or before deadline versus completed after deadline.</div>
          {completionPerformance.onTime + completionPerformance.delayed ? (
            <ReactApexChart options={completionChartOptions} series={[completionPerformance.onTime, completionPerformance.delayed]} type="pie" height={300} />
          ) : (
            <Alert variant="info" className="mb-0">No completed tasks with both a deadline and completion time are available yet.</Alert>
          )}
        </CardBody>
      </Card>

      <Card className="mb-4">
        <CardBody>
          <div className="d-flex justify-content-between align-items-start gap-3 mb-3">
            <div>
              <h4 className="card-title mb-1">Group Pendency</h4>
              <div className="text-muted">Pending and exceeded-deadline tasks by role group.</div>
            </div>
            <Badge bg={groupWorkload.some((group) => group.overdue) ? 'danger' : 'light'} text={groupWorkload.some((group) => group.overdue) ? undefined : 'dark'}>
              {groupWorkload.reduce((count, group) => count + group.overdue, 0)} exceeded
            </Badge>
          </div>
          {!groupWorkload.length ? <Alert variant="info" className="mb-0">No groups found.</Alert> : (
            <div className="table-responsive">
              <Table hover className="table-nowrap align-middle mb-0">
                <thead>
                  <tr>
                    <th>Group</th>
                    <th>Members</th>
                    <th>Total</th>
                    <th>Open</th>
                    <th>Pending</th>
                    <th>Exceeded</th>
                  </tr>
                </thead>
                <tbody>
                  {groupWorkload.map((group) => (
                    <tr key={group.group}>
                      <td className="fw-semibold">{group.group}</td>
                      <td>{group.members}</td>
                      <td>{group.total}</td>
                      <td>{group.open}</td>
                      <td><Badge bg={group.pending ? 'warning' : 'success'} text={group.pending ? 'dark' : undefined}>{group.pending}</Badge></td>
                      <td><Badge bg={group.overdue ? 'danger' : 'success'}>{group.overdue}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </CardBody>
      </Card>

      <Card className="mb-0">
        <CardBody>
          <div className="d-flex justify-content-between align-items-start gap-3 mb-3">
            <div>
              <h4 className="card-title mb-1">Team Workload</h4>
              <div className="text-muted">Open and exceeded-deadline tasks by assignee.</div>
            </div>
            <Badge bg="light" text="dark">{users.length} assignees</Badge>
          </div>
          {!workload.length ? <Alert variant="info" className="mb-0">No assignees found.</Alert> : (
            <div className="table-responsive">
              <Table hover className="table-nowrap align-middle mb-0">
                <thead>
                  <tr>
                    <th>Assignee</th>
                    <th>Role</th>
                    <th>Total</th>
                    <th>Open</th>
                    <th>Pending</th>
                    <th>Exceeded</th>
                  </tr>
                </thead>
                <tbody>
                  {workload.map(({ user, total, open, pending, overdue }) => (
                    <tr key={user._id}>
                      <td>
                        <div className="fw-semibold">{user.name}</div>
                        <div className="text-muted fs-13">{user.email}</div>
                      </td>
                      <td>{user.role}</td>
                      <td>{total}</td>
                      <td>{open}</td>
                      <td><Badge bg={pending ? 'warning' : 'success'} text={pending ? 'dark' : undefined}>{pending}</Badge></td>
                      <td><Badge bg={overdue ? 'danger' : 'success'}>{overdue}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </CardBody>
      </Card>
    </>
  )
}

export default AdminDashboard
