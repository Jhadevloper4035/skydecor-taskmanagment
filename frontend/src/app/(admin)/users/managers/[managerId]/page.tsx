import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import { useAuthContext } from '@/context/useAuthContext'
import { useUserManagementStore } from '@/store/userManagementStore'
import { useEffect, useMemo } from 'react'
import { Alert, Badge, Card, CardBody, Table } from 'react-bootstrap'
import { Link, useParams } from 'react-router-dom'

const ManagerTeamPage = () => {
  const { managerId } = useParams()
  const { user } = useAuthContext()
  const users = useUserManagementStore((state) => state.users)
  const loading = useUserManagementStore((state) => state.loading)
  const error = useUserManagementStore((state) => state.error)
  const fetchUsers = useUserManagementStore((state) => state.fetchUsers)
  const clearUsers = useUserManagementStore((state) => state.clearUsers)
  const canManageUsers = user?.role === 'superadmin' || user?.role === 'admin'
  const manager = users.find((item) => item._id === managerId && ['manager', 'team-lead'].includes(item.role))
  const team = useMemo(() => users.filter((item) => item.manager === managerId), [managerId, users])

  useEffect(() => {
    if (canManageUsers) fetchUsers().catch(() => undefined)
    else clearUsers()
  }, [canManageUsers, clearUsers, fetchUsers])

  if (!canManageUsers) {
    return <Alert variant="warning">Only administrators can view teams.</Alert>
  }

  if (!loading && !manager) {
    return <Alert variant="warning">Team leader not found.</Alert>
  }

  return (
    <>
      <PageMetaData title={manager ? `${manager.name}'s ${manager.role === 'manager' ? 'Team Leads' : 'Team'}` : 'Team'} />
      <Card>
        <CardBody>
          <div className="d-flex align-items-start justify-content-between gap-3 mb-3">
            <div>
              <h4 className="card-title mb-1">{manager ? `${manager.name}'s ${manager.role === 'manager' ? 'Team Leads' : 'Team'}` : 'Team'}</h4>
              {manager && <p className="text-muted mb-0">{manager.territories?.join(' · ') || manager.role} · {manager.role === 'manager' ? `${team.length} team leads` : `${team.length}/20 members`}</p>}
            </div>
            <Link to="/users" className="btn btn-sm btn-outline-secondary">
              All Users
            </Link>
          </div>
          {error && <Alert variant="danger">{error}</Alert>}
          <div className="table-responsive">
            <Table className="align-middle mb-0" style={{ minWidth: 620 }}>
              <thead>
                <tr>
                  <th>{manager?.role === 'manager' ? 'Team Lead' : 'Team Member'}</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Timezone</th>
                </tr>
              </thead>
              <tbody>
                {loading && !users.length && (
                  <tr>
                    <td colSpan={4} className="text-center py-5">
                      <Spinner className="spinner-border-sm me-2" tag="span" />
                      <span className="text-muted">Loading team...</span>
                    </td>
                  </tr>
                )}
                {team.map((member) => (
                  <tr key={member._id}>
                    <td>
                      <div className="fw-medium">{member.name}</div>
                      <div className="text-muted fs-13">{member.email}</div>
                      <div className="text-muted fs-13">{member.phone || 'Mobile not added'}</div>
                    </td>
                    <td><Badge bg="success">{member.role}</Badge></td>
                    <td><Badge bg={member.status === 'active' ? 'success' : 'secondary'}>{member.status}</Badge></td>
                    <td>{member.timezone || 'UTC'}</td>
                  </tr>
                ))}
                {!loading && !team.length && (
                  <tr>
                    <td colSpan={4} className="text-center text-muted py-4">
                      {manager?.role === 'manager' ? 'This manager has no team leads yet' : 'This team lead has no members yet'}
                    </td>
                  </tr>
                )}
              </tbody>
            </Table>
          </div>
        </CardBody>
      </Card>
    </>
  )
}

export default ManagerTeamPage
