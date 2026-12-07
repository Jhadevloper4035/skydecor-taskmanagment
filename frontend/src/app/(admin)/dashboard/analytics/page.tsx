import { useEffect, useState } from 'react'
import { Alert, Badge, Card, CardBody, Col, ProgressBar, Row, Table } from 'react-bootstrap'
import { Link } from 'react-router-dom'

import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import DashboardReminders from '@/components/DashboardReminders'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'
import type { ApexOptions } from 'apexcharts'
import type { UserType } from '@/types/auth'
import type { DashboardTaskSummary } from '@/types/dashboard'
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
const statusColor = (status: string) => (status === 'Done' ? 'success' : status === 'Blocked' ? 'danger' : ['In Progress', 'Review', 'Testing'].includes(status) ? 'warning' : 'primary')

const AdminDashboard = () => {
  const token = useAuthStore((state) => state.token)
  const role = useAuthStore((state) => state.user?.role)
  const [summary, setSummary] = useState<DashboardTaskSummary<Task>>()
  const [users, setUsers] = useState<TaskUser[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token) return

    setLoading(true)
    setError('')
    Promise.all([
      apiFetch<{ data: DashboardTaskSummary<Task> }>('/tasks/dashboard-summary', { token }),
      apiFetch<{ data: TaskUser[] }>('/tasks/assignees', { token }),
    ])
      .then(([taskRes, userRes]) => {
        setSummary(taskRes.data)
        setUsers(Array.isArray(userRes.data) ? userRes.data : [])
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load task dashboard'))
      .finally(() => setLoading(false))
  }, [token])

  const groups = summary?.assignees || []
  const count = (field: 'total' | 'open' | 'done' | 'dueToday' | 'overdue' | 'onTime' | 'late') => groups.reduce((total, group) => total + group[field], 0)
  const totalTasks = count('total')
  const completion = totalTasks ? Math.round((count('done') / totalTasks) * 100) : 0
  const completionPerformance = { onTime: count('onTime'), delayed: count('late') }
  const completionChartOptions: ApexOptions = {
    labels: ['Completed on time', 'Completed late'],
    colors: ['#22c55e', '#ef4444'],
    legend: { position: 'bottom' },
    dataLabels: { enabled: true, formatter: (value) => `${Math.round(Number(value))}%` },
    tooltip: { y: { formatter: (value) => `${value} task${Number(value) === 1 ? '' : 's'}` } },
  }
  const priorityTasks = summary?.priorityTasks || []
  const workload = users.map((user) => {
    const group = groups.find((item) => item._id === user._id)
    return { user, total: group?.total || 0, open: group?.open || 0, pending: group?.pending || 0, overdue: group?.overdue || 0 }
  })
  const groupWorkload = [...new Set(users.map((user) => user.role).filter(Boolean))].sort().map((role) => {
    const members = workload.filter((item) => item.user.role === role)
    const sum = (field: 'total' | 'open' | 'pending' | 'overdue') => members.reduce((total, item) => total + item[field], 0)
    return { group: role, members: members.length, total: sum('total'), open: sum('open'), pending: sum('pending'), overdue: sum('overdue') }
  })
  const blocked = summary?.statuses.find((item) => item._id === 'Blocked')?.count || 0
  const stats = [
    { label: 'Open Tasks', value: count('open'), note: 'Active work', bg: 'primary' },
    { label: 'Due Today', value: count('dueToday'), note: 'Today', bg: 'warning' },
    { label: 'Exceeded Deadline', value: count('overdue'), note: 'Needs action', bg: count('overdue') ? 'danger' : 'success' },
    { label: 'Blocked', value: blocked, note: 'Unblock', bg: blocked ? 'danger' : 'success' },
    { label: 'Completed', value: count('done'), note: `${completion}% done`, bg: 'success' },
    { label: 'Assignees', value: users.length, note: 'Active team', bg: 'secondary' },
  ]

  return (
    <>
      <PageBreadcrumb title="Admin Dashboard" subName="Task Management" />
      <PageMetaData title="Admin Dashboard" />
      <DashboardReminders />

      <div className="d-flex justify-content-between align-items-center gap-3 flex-wrap mb-4">
        <div className="text-muted">Team task overview for ownership, priority, deadlines, and blockers.</div>
        <div className="d-flex gap-2 flex-wrap ms-auto">
          {!['admin', 'superadmin'].includes(role || '') && <Link to="/tasks/create" className="btn btn-primary text-nowrap">Create Task</Link>}
          <Link to="/tasks/exceeded-deadline" className="btn btn-outline-danger text-nowrap">Exceeded Deadline</Link>
          <Link to="/tasks/all" className="btn btn-outline-primary text-nowrap">All Tasks</Link>
        </div>
      </div>

      {error && <Alert variant="danger">{error}</Alert>}
      {loading && !summary ? (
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
                const count = summary?.statuses.find((item) => item._id === status)?.count || 0
                const percent = totalTasks ? Math.round((count / totalTasks) * 100) : 0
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
