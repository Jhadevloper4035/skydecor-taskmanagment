import { useEffect, useMemo, useState } from 'react'
import { Alert, Badge, Card, CardBody, Col, Row, Table } from 'react-bootstrap'
import { Link } from 'react-router-dom'

import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import TodoCompletedList from '@/components/TodoCompletedList'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'
import { taskStatusLabel } from '@/utils/taskStatus'
import type { UserType } from '@/types/auth'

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
  projectEpic?: string
}

const dateText = (value?: string) => (value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value)) : 'No date')
const dayKey = (value: string | Date) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
const isToday = (value?: string) => Boolean(value && dayKey(value) === dayKey(new Date()))
const isOverdue = (task: Task) => Boolean(task.dueDate && task.status !== 'Done' && new Date(task.dueDate).getTime() < Date.now())
const statusColor = (status: string) => (status === 'Done' ? 'success' : status === 'Blocked' ? 'danger' : ['In Progress', 'Review', 'Testing'].includes(status) ? 'warning' : 'primary')
const priorityColor = (priority: string) => (priority === 'Critical' || priority === 'High' ? 'danger' : priority === 'Medium' ? 'warning' : 'success')

const Profile = () => {
  const token = useAuthStore((state) => state.token)
  const user = useAuthStore((state) => state.user)
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const title = ['admin', 'superadmin'].includes(user?.role || '') ? 'Task Dashboard' : 'My Task Dashboard'

  useEffect(() => {
    if (!token) return

    setLoading(true)
    setError('')
    apiFetch<{ data: Task[] }>('/tasks', { token })
      .then((res) => setTasks(res.data))
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load task dashboard'))
      .finally(() => setLoading(false))
  }, [token])

  const openTasks = tasks.filter((task) => task.status !== 'Done')
  const dueTodayTasks = openTasks.filter((task) => isToday(task.dueDate))
  const overdueTasks = openTasks.filter(isOverdue)
  const blockedTasks = openTasks.filter((task) => task.status === 'Blocked')
  const doneTasks = tasks.filter((task) => task.status === 'Done')
  const focusTasks = useMemo(
    () =>
      [...openTasks]
        .sort((a, b) => {
          const priority = Number(b.priority === 'Critical') - Number(a.priority === 'Critical') || Number(b.priority === 'High') - Number(a.priority === 'High')
          return priority || new Date(a.dueDate || a.createdAt || 0).getTime() - new Date(b.dueDate || b.createdAt || 0).getTime()
        })
        .slice(0, 8),
    [openTasks],
  )

  const stats = [
    { label: 'Open Tasks', value: openTasks.length, variant: 'primary' },
    { label: 'Due Today', value: dueTodayTasks.length, variant: 'warning' },
    { label: 'Exceeded Deadline', value: overdueTasks.length, variant: overdueTasks.length ? 'danger' : 'success' },
    { label: 'Completed', value: doneTasks.length, variant: 'success' },
  ]

  return (
    <>
      <PageBreadcrumb subName="Task Management" title={title} />
      <PageMetaData title={title} />

      <Row>
        {stats.map((item) => (
          <Col md={6} xl={3} key={item.label}>
            <Card>
              <CardBody>
                <div className="text-muted fs-13">{item.label}</div>
                <div className="d-flex align-items-center justify-content-between mt-2">
                  <h3 className="mb-0">{item.value}</h3>
                  <Badge bg={item.variant} text={item.variant === 'warning' ? 'dark' : undefined}>{['admin', 'superadmin'].includes(user?.role || '') ? 'Tasks' : 'Mine'}</Badge>
                </div>
              </CardBody>
            </Card>
          </Col>
        ))}
      </Row>

      <Card>
        <CardBody>
          <div className="d-flex align-items-center justify-content-between mb-3">
            <div>
              <h4 className="card-title mb-1">Focus Tasks</h4>
              <div className="text-muted">{user?.name || 'User'}, these tasks need attention first.</div>
            </div>
            <div className="d-flex gap-2">
              <Link to="/tasks/exceeded-deadline" className="btn btn-sm btn-outline-danger">Exceeded Deadline</Link>
              <Badge bg={blockedTasks.length ? 'danger' : 'success'} className="d-inline-flex align-items-center justify-content-center text-center">
                {blockedTasks.length} blocked
              </Badge>
              <Badge bg={overdueTasks.length ? 'danger' : 'success'} className="d-inline-flex align-items-center justify-content-center text-center">
                {overdueTasks.length} exceeded
              </Badge>
            </div>
          </div>
          {loading && !tasks.length ? (
            <div className="text-center py-5">
              <Spinner className="spinner-border-sm me-2" tag="span" />
              <span className="text-muted">Loading task dashboard...</span>
            </div>
          ) : null}
          {error && <Alert variant="danger">{error}</Alert>}
          {!focusTasks.length && !error && !loading ? <Alert variant="info">No open tasks.</Alert> : null}
          {focusTasks.length ? (
            <div className="table-responsive">
              <Table hover className="table-nowrap align-middle mb-0">
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Deadline</th>
                    <th>Status</th>
                    <th>Priority</th>
                    <th className="text-end">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {focusTasks.map((task) => (
                    <tr key={task._id}>
                      <td>
                        <div className="fw-medium">{task.title}</div>
                        <div className="text-muted fs-13">{task.ticketNumber || 'No ticket'} · {task.projectEpic || 'No project'}</div>
                      </td>
                      <td>
                        {dateText(task.dueDate)}
                        {isOverdue(task) && <Badge bg="danger" className="ms-2">Exceeded Deadline</Badge>}
                      </td>
                      <td><Badge bg={statusColor(task.status)}>{taskStatusLabel(task.status)}</Badge></td>
                      <td><Badge bg={priorityColor(task.priority)} text={task.priority === 'Medium' ? 'dark' : undefined}>{task.priority}</Badge></td>
                      <td className="text-end"><Link to={`/tasks/${task._id}`} className="btn btn-sm btn-outline-primary">Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          ) : null}
        </CardBody>
      </Card>

      <TodoCompletedList />
    </>
  )
}

export default Profile
