import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import { useAuthContext } from '@/context/useAuthContext'
import { useUserManagementStore } from '@/store/userManagementStore'
import { useEffect, useMemo } from 'react'
import { Alert, Badge, Card, CardBody, Table } from 'react-bootstrap'
import { Link } from 'react-router-dom'

type LeadershipRole = 'manager' | 'team-lead'

type LeadersPageProps = {
  role?: LeadershipRole
}

const LeadersPage = ({ role = 'manager' }: LeadersPageProps) => {
  const { user } = useAuthContext()
  const users = useUserManagementStore((state) => state.users)
  const loading = useUserManagementStore((state) => state.loading)
  const error = useUserManagementStore((state) => state.error)
  const fetchUsers = useUserManagementStore((state) => state.fetchUsers)
  const clearUsers = useUserManagementStore((state) => state.clearUsers)
  const canManageUsers = user?.role === 'superadmin' || user?.role === 'admin'
  const leaders = useMemo(() => users.filter((item) => item.role === role), [role, users])
  const leaderLabel = role === 'manager' ? 'Manager' : 'Team Lead'
  const leaderTitle = role === 'manager' ? 'All Managers' : 'All Team Leads'
  const teamSize = (leaderId: string) => users.filter((item) => item.manager === leaderId).length
  const reportingManager = (leaderId?: string) => users.find((item) => item._id === leaderId)?.name || 'Unassigned'

  useEffect(() => {
    if (canManageUsers) fetchUsers().catch(() => undefined)
    else clearUsers()
  }, [canManageUsers, clearUsers, fetchUsers])

  if (!canManageUsers) {
    return <Alert variant="warning">Only administrators can view {leaderTitle.toLowerCase()}.</Alert>
  }

  return (
    <>
      <PageMetaData title={leaderTitle} />
      <Card>
        <CardBody>
          <h4 className="card-title mb-3">{leaderTitle}</h4>
          {error && <Alert variant="danger">{error}</Alert>}
          <div className="table-responsive">
            <Table className="align-middle mb-0" style={{ minWidth: 700 }}>
              <thead>
                <tr>
                  <th>{leaderLabel}</th>
                  {role === 'team-lead' && <th>Reports To</th>}
                  <th>Status</th>
                  <th>{role === 'manager' ? 'Team Leads' : 'Team Members'}</th>
                  <th className="text-end">Action</th>
                </tr>
              </thead>
              <tbody>
                {loading && !users.length && (
                  <tr>
                    <td colSpan={role === 'team-lead' ? 5 : 4} className="text-center py-5">
                      <Spinner className="spinner-border-sm me-2" tag="span" />
                      <span className="text-muted">Loading {leaderTitle.toLowerCase()}...</span>
                    </td>
                  </tr>
                )}
                {leaders.map((leader) => (
                  <tr key={leader._id}>
                    <td>
                      <div className="fw-medium">{leader.name}</div>
                      <div className="text-muted fs-13">{leader.email}</div>
                      <div className="text-muted fs-13">{leader.phone || 'Mobile not added'}</div>
                      <div className="text-muted fs-13">{leader.territories?.join(' · ') || leaderLabel}</div>
                    </td>
                    {role === 'team-lead' && <td>{reportingManager(leader.manager)}</td>}
                    <td>
                      <Badge bg={leader.status === 'active' ? 'success' : 'secondary'}>{leader.status}</Badge>
                    </td>
                    <td>{teamSize(leader._id)} {role === 'manager' ? 'team leads' : '/20 members'}</td>
                    <td className="text-end">
                      <Link to={`/users/managers/${leader._id}`} className="btn btn-sm btn-outline-primary">
                        View Team
                        <IconifyIcon icon="bx:chevron-right" className="ms-1" />
                      </Link>
                    </td>
                  </tr>
                ))}
                {!loading && !leaders.length && (
                  <tr>
                    <td colSpan={role === 'team-lead' ? 5 : 4} className="text-center text-muted py-4">
                      No {leaderTitle.toLowerCase()} found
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

export default LeadersPage
