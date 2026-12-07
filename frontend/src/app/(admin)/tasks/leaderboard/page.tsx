import { useEffect, useState } from 'react'
import { Alert, Badge, Button, ButtonGroup, Card, CardBody, Form, Table } from 'react-bootstrap'

import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'

type LeaderboardEntry = {
  rank: number
  user: { _id: string; name: string; role: string }
  assigned: number
  completed: number
  onTime: number
  delayed: number
}

type LeaderboardLevel = 'manager' | 'team-lead' | 'individual'

const levelContent: Record<LeaderboardLevel, { label: string; personLabel: string; description: string }> = {
  manager: { label: 'Manager level', personLabel: 'Manager', description: 'Compare managers only.' },
  'team-lead': { label: 'Team Lead level', personLabel: 'Team Lead', description: 'Compare team leads only.' },
  individual: { label: 'Individual level', personLabel: 'Individual', description: 'Compare individual contributors only. Managers and team leads are excluded.' },
}

const currentMonth = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

const rankVariant = (rank: number) => rank === 1 ? 'warning' : rank === 2 ? 'secondary' : rank === 3 ? 'danger' : 'light'

const TaskLeaderboard = () => {
  const token = useAuthStore((state) => state.token)
  const [month, setMonth] = useState(currentMonth)
  const [level, setLevel] = useState<LeaderboardLevel>('individual')
  const [entries, setEntries] = useState<LeaderboardEntry[]>([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token) return
    setLoading(true)
    setError('')
    let cancelled = false
    apiFetch<{ data: LeaderboardEntry[]; meta: { total: number } }>(`/tasks/leaderboard?month=${encodeURIComponent(month)}&level=${level}&page=${page}`, { token })
      .then((response) => { if (!cancelled) { setEntries(response.data); setTotal(response.meta.total) } })
      .catch((reason) => { if (!cancelled) setError(reason instanceof Error ? reason.message : 'Unable to load leaderboard') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [level, month, page, token])

  return (
    <>
      <PageBreadcrumb subName="Task Management" title="Monthly Leaderboard" />
      <PageMetaData title="Monthly Leaderboard" />
      <Card className="border-0 shadow-sm">
        <CardBody>
          <div className="mb-4">
            <h4 className="card-title mb-1">Monthly Task Leaderboard</h4>
            <div className="text-muted">{levelContent[level].description} Ranked by on-time completions, then completed tasks and fewer delays.</div>
          </div>
          <div className="d-flex align-items-end gap-3 flex-wrap mb-4">
            <Form.Group className="mb-0" style={{ minWidth: 180 }}>
              <Form.Label className="small text-muted mb-1">Month</Form.Label>
              <Form.Control type="month" value={month} onChange={(event) => { setMonth(event.target.value); setPage(1) }} />
            </Form.Group>
            <ButtonGroup className="flex-nowrap" aria-label="Leaderboard level">
              {(Object.keys(levelContent) as LeaderboardLevel[]).map((item) => (
                <Button key={item} type="button" variant={level === item ? 'primary' : 'outline-primary'} onClick={() => { setLevel(item); setPage(1) }}>
                  {levelContent[item].label}
                </Button>
              ))}
            </ButtonGroup>
          </div>
          {error && <Alert variant="danger">{error}</Alert>}
          {loading ? <div className="py-5 text-center"><Spinner className="spinner-border-sm me-2" tag="span" />Loading leaderboard...</div> : !entries.length ? <Alert variant="info" className="mb-0">No {levelContent[level].personLabel.toLowerCase()}s found for this month.</Alert> : (
            <div className="table-responsive">
              <Table hover className="align-middle mb-0" style={{ minWidth: 760 }}>
                <thead><tr><th>Position</th><th>{levelContent[level].personLabel}</th><th>Tasks assigned</th><th>Completed</th><th>On time</th><th>Delayed</th></tr></thead>
                <tbody>{entries.map((entry) => <tr key={entry.user._id}>
                  <td><Badge bg={rankVariant(entry.rank)} text={entry.rank === 1 || entry.rank > 3 ? 'dark' : undefined}>#{entry.rank}</Badge></td>
                  <td><div className="fw-semibold">{entry.user.name}</div><div className="text-muted fs-13 text-capitalize">{entry.user.role.replaceAll('-', ' ')}</div></td>
                  <td>{entry.assigned}</td>
                  <td><Badge bg={entry.completed ? 'success' : 'light'} text={entry.completed ? undefined : 'dark'}>{entry.completed}</Badge></td>
                  <td><Badge bg={entry.onTime ? 'success' : 'light'} text={entry.onTime ? undefined : 'dark'}>{entry.onTime}</Badge></td>
                  <td><Badge bg={entry.delayed ? 'danger' : 'success'}>{entry.delayed}</Badge></td>
                </tr>)}</tbody>
              </Table>
            </div>
          )}
          {total > 50 && <div className="d-flex align-items-center gap-2 mt-3"><Button variant="outline-primary" size="sm" disabled={loading || page === 1} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page} of {Math.ceil(total / 50)}</span><Button variant="outline-primary" size="sm" disabled={loading || page * 50 >= total} onClick={() => setPage(page + 1)}>Next</Button></div>}
        </CardBody>
      </Card>
    </>
  )
}

export default TaskLeaderboard
