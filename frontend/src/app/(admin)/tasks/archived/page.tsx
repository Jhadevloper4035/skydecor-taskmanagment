import { useEffect, useState } from 'react'
import { Alert, Button, Card, CardBody, Table } from 'react-bootstrap'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'

type ArchivedTask = { _id: string; title: string; ticketNumber?: string }

export default function ArchivedTasks() {
  const token = useAuthStore((state) => state.token)
  const user = useAuthStore((state) => state.user)
  const [tasks, setTasks] = useState<ArchivedTask[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [restoring, setRestoring] = useState('')

  useEffect(() => {
    if (!token) return
    apiFetch<{ data: ArchivedTask[] }>('/tasks/archived', { token })
      .then(({ data }) => setTasks(data))
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load archived tasks'))
      .finally(() => setLoading(false))
  }, [token])

  const restore = async (task: ArchivedTask) => {
    if (!token) return
    setRestoring(task._id)
    setError('')
    try {
      await apiFetch(`/tasks/${task._id}/restore`, { token, method: 'POST' })
      setTasks((current) => current.filter((item) => item._id !== task._id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to restore task')
    } finally {
      setRestoring('')
    }
  }

  return <>
    <PageBreadcrumb subName="Task Management" title="Archived Tasks" />
    <Card><CardBody>
      {error && <Alert variant="danger" role="alert">{error}</Alert>}
      {loading ? <p>Loading tasks…</p> : tasks.length === 0 ? <p>No archived tasks.</p> :
        <Table responsive><thead><tr><th>Ticket</th><th>Task</th>{!['admin', 'superadmin'].includes(user?.role || '') && <th>Action</th>}</tr></thead>
          <tbody>{tasks.map((task) => <tr key={task._id}><td>{task.ticketNumber || '—'}</td><td>{task.title}</td>{!['admin', 'superadmin'].includes(user?.role || '') && <td><Button size="sm" disabled={Boolean(restoring)} onClick={() => void restore(task)}>{restoring === task._id ? 'Restoring…' : 'Restore'}</Button></td>}</tr>)}</tbody>
        </Table>}
    </CardBody></Card>
  </>
}
