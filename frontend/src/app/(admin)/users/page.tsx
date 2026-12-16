import PageMetaData from '@/components/PageTitle'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import Spinner from '@/components/Spinner'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import { useAuthContext } from '@/context/useAuthContext'
import { apiFetch } from '@/helpers/api'
import { indianMobilePattern, mobileDigits } from '@/helpers/phone'
import { useAuthStore } from '@/store/authStore'
import { toast } from 'react-toastify'
import { useUserManagementStore } from '@/store/userManagementStore'
import type { UserType } from '@/types/auth'
import { FormEvent, useEffect, useMemo, useState } from 'react'
import { Alert, Badge, Button, Card, CardBody, Col, Form, InputGroup, Modal, Row, Table } from 'react-bootstrap'
import { Link, useSearchParams } from 'react-router-dom'

const privilegedRoles = ['admin']
const nonReportingRoles = [...privilegedRoles, 'director']
const statuses = ['active', 'inactive', 'invited', 'suspended'] as const
type Department = { _id: string; name: string; code: string; manager?: string | Pick<UserType, '_id' | 'name'> }

const roleBadge = (role: UserType['role']) => {
  if (role === 'admin') return 'danger'
  return 'success'
}

const statusBadge = (status: UserType['status']) => {
  if (status === 'active') return 'success'
  if (status === 'suspended') return 'danger'
  if (status === 'invited') return 'warning'
  return 'secondary'
}

const isInManagerBranch = (person: UserType, managerId: string, users: UserType[]) => {
  if (person._id === managerId) return true
  let parentId = person.manager
  const visited = new Set<string>()
  while (parentId && !visited.has(parentId)) {
    if (parentId === managerId) return true
    visited.add(parentId)
    parentId = users.find((item) => item._id === parentId)?.manager
  }
  return false
}

const emptyEditForm = {
  name: '',
  email: '',
  phone: '',
  designation: '',
  department: '',
  role: 'sales' as UserType['role'],
  manager: '',
  additionalDirectors: [] as string[],
  reportingTo: [] as string[],
  status: 'active' as UserType['status'],
  timezone: 'UTC',
}

const UsersPage = () => {
  const [searchParams, setSearchParams] = useSearchParams()
  const { user } = useAuthContext()
  const token = useAuthStore((state) => state.token)
  const users = useUserManagementStore((state) => state.users)
  const loading = useUserManagementStore((state) => state.loading)
  const clearUsers = useUserManagementStore((state) => state.clearUsers)
  const fetchUsers = useUserManagementStore((state) => state.fetchUsers)
  const roles = useUserManagementStore((state) => state.roles)
  const fetchRoles = useUserManagementStore((state) => state.fetchRoles)
  const updateUserInStore = useUserManagementStore((state) => state.updateUser)
  const [editingUser, setEditingUser] = useState<UserType | null>(null)
  const [editForm, setEditForm] = useState(emptyEditForm)
  const [passwordUser, setPasswordUser] = useState<UserType | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [sendingWelcome, setSendingWelcome] = useState('')
  const [error, setError] = useState('')
  const [departments, setDepartments] = useState<Department[]>([])
  const [departmentFilter, setDepartmentFilter] = useState('')
  const [managerFilter, setManagerFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const isManager = user?.role === 'manager'
  const isDirector = user?.role === 'director'
  const isAdmin = ['admin', 'superadmin'].includes(user?.role || '')
  const canManageUsers = ['admin', 'superadmin'].includes(user?.role || '') || isDirector || isManager
  const pageTitle = isDirector || isManager ? 'My Team' : 'All Users'
  const roleFilter = ['director', 'manager', 'team-lead'].includes(searchParams.get('role') || '') ? searchParams.get('role') || '' : ''
  const editableRoles = (item: UserType) =>
    roles.map((role) => role.name).filter((role) => role === item.role || ['admin', 'superadmin'].includes(user?.role || '') || (!privilegedRoles.includes(role) && (!isDirector || role !== 'director') && (!isManager || role !== 'manager')))
  const reportingRole = editForm.role === 'manager' ? 'director' : editForm.role === 'team-lead' ? 'manager' : 'team-lead'
  const reportingUsers = users.filter((item) => item.role === reportingRole && item.status === 'active')
  const reportingLabel = editForm.role === 'manager' ? 'Reporting Director' : editForm.role === 'team-lead' ? 'Reporting Manager' : 'Team Lead'
  const managerName = (managerId?: string) => users.find((item) => item._id === managerId)?.name || 'Unassigned'
  const teamSize = (managerId: string) => users.filter((item) => item.manager === managerId).length
  const managerOptions = useMemo(() => {
    const options = [...(isManager && user ? [user] : []), ...users.filter((item) => item.role === 'manager')]
    return [...new Map(options.map((item) => [item._id, item])).values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [isManager, user, users])

  const visibleUsers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return users.filter((item) => (
      (!roleFilter || item.role === roleFilter)
      && (!managerFilter || isInManagerBranch(item, managerFilter, users))
      && (!departmentFilter || item.department === departmentFilter)
      && (!statusFilter || item.status === statusFilter)
      && (!query || [item.name, item.email, item.phone, item.designation, item.role].filter(Boolean).some((value) => String(value).toLowerCase().includes(query)))
    ))
  }, [departmentFilter, managerFilter, roleFilter, searchQuery, statusFilter, users])
  const totalPages = Math.max(1, Math.ceil(visibleUsers.length / 50))
  const currentPage = Math.min(page, totalPages)
  const pageUsers = visibleUsers.slice((currentPage - 1) * 50, currentPage * 50)
  useEffect(() => { setPage(1) }, [departmentFilter, managerFilter, roleFilter, searchQuery, statusFilter])

  const userStats = useMemo(() => ({
    total: users.length,
    active: users.filter((item) => item.status === 'active').length,
    suspended: users.filter((item) => item.status === 'suspended').length,
    unassigned: users.filter((item) => !nonReportingRoles.includes(item.role) && !item.manager).length,
  }), [users])
  const directoryGroups = useMemo(() => [
    { role: '', label: 'All Users', description: 'Everyone in the directory', value: userStats.total, variant: 'primary' },
    { role: 'director', label: 'Directors', description: 'People overseeing managers', value: users.filter((item) => item.role === 'director').length, variant: 'warning' },
    { role: 'manager', label: 'Managers', description: 'People leading teams', value: users.filter((item) => item.role === 'manager').length, variant: 'success' },
    { role: 'team-lead', label: 'Team Leads', description: 'People guiding members', value: users.filter((item) => item.role === 'team-lead').length, variant: 'info' },
  ], [userStats.total, users])
  const hasFilters = Boolean(departmentFilter || managerFilter || roleFilter || statusFilter || searchInput)
  const setDirectoryGroup = (role: string) => {
    const nextParams = new URLSearchParams(searchParams)
    if (role) nextParams.set('role', role)
    else nextParams.delete('role')
    setSearchParams(nextParams, { replace: true })
  }
  const clearFilters = () => {
    setDepartmentFilter('')
    setManagerFilter('')
    setStatusFilter('')
    setSearchInput('')
    setSearchQuery('')
    setDirectoryGroup('')
  }

  const searchUsers = (event: FormEvent) => {
    event.preventDefault()
    setSearchQuery(searchInput)
  }

  useEffect(() => {
    if (!canManageUsers) {
      clearUsers()
      return
    }

    Promise.all([
      fetchUsers(),
      fetchRoles(),
      token ? apiFetch<{ data: Department[] }>('/projects/departments', { token }) : Promise.reject(new Error('Please sign in again')),
    ])
      .then(([, , departmentResponse]) => setDepartments(departmentResponse.data))
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load users'))
  }, [canManageUsers, clearUsers, fetchRoles, fetchUsers, token])

  const updateUser = async (id: string, patch: Omit<Partial<UserType>, 'manager'> & { manager?: string | null }) => {
    setError('')
    setMessage('')

    try {
      await updateUserInStore(id, patch)
      toast.success('User updated')
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to update user')
      return false
    }
  }

  const closePasswordModal = () => {
    setPasswordUser(null)
    setNewPassword('')
    setConfirmPassword('')
    setPasswordError('')
  }

  const resetPassword = async (event: FormEvent) => {
    event.preventDefault()
    if (!passwordUser) return
    if (newPassword !== confirmPassword) { setPasswordError('Passwords do not match'); toast.error('Passwords do not match'); return }
    setPasswordError('')
    setPasswordSaving(true)
    try {
      await apiFetch(`/users/${passwordUser._id}/reset-password`, { method: 'POST', token, body: JSON.stringify({ password: newPassword }) })
      const isOwnAccount = passwordUser._id === user?._id
      const name = passwordUser.name
      closePasswordModal()
      if (isOwnAccount) useAuthStore.getState().clearSession()
      else setMessage(`Password changed for ${name}. Their existing sessions have been signed out.`)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Unable to change password')
    } finally { setPasswordSaving(false) }
  }

  const sendWelcomeEmail = async (item: UserType) => {
    if (!window.confirm(`Queue a welcome email for ${item.name} at ${item.email}? It will include instructions to set or change their password.`)) return
    setError('')
    setMessage('')
    setSendingWelcome(item._id)
    try {
      await apiFetch(`/users/${item._id}/welcome-email`, { method: 'POST', token })
      setMessage(`Welcome email queued for ${item.name}; sending has started. Refresh Notification Monitor to check its status.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to queue welcome email')
    } finally {
      setSendingWelcome('')
    }
  }

  const openEdit = (item: UserType) => {
    setError('')
    setEditingUser(item)
    setEditForm({
      name: item.name,
      email: item.email,
      phone: mobileDigits(item.phone || ''),
      designation: item.designation || '',
      department: item.department || '',
      role: item.role,
      manager: item.manager || '',
      additionalDirectors: item.additionalDirectors || [],
      reportingTo: item.reportingTo || [item.manager, ...(item.additionalDirectors || [])].filter((id): id is string => Boolean(id)),
      status: item.status,
      timezone: item.timezone || 'UTC',
    })
  }

  const closeEdit = () => {
    setEditingUser(null)
    setEditForm(emptyEditForm)
  }

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault()
    if (!editingUser) return

    const name = editForm.name.trim()
    const email = editForm.email.trim()
    const phone = editForm.phone.trim()

    if (!name) {
      setError('Enter a user name')
      return
    }

    if (!email) {
      setError('Enter a user email')
      return
    }

    if (!indianMobilePattern.test(phone)) {
      setError('Enter a valid 10-digit Indian mobile number starting with 6–9')
      return
    }

    try {
      Intl.DateTimeFormat(undefined, { timeZone: editForm.timezone.trim() || 'UTC' })
    } catch {
      setError('Select a valid timezone')
      return
    }

    const patch: Omit<Partial<UserType>, 'manager'> & { manager?: string | null } = {
      name,
      email,
      phone: `+91${phone}`,
      designation: editForm.designation.trim(),
      role: editForm.role,
      manager: editForm.manager || null,
      additionalDirectors: editForm.additionalDirectors,
      status: editForm.status,
      timezone: editForm.timezone.trim() || 'UTC',
    }

    if (isAdmin) {
      patch.reportingTo = editForm.reportingTo
      if (editForm.department !== (editingUser.department || '')) patch.department = editForm.department || null
    }

    if (await updateUser(editingUser._id, patch)) {
      closeEdit()
    }
  }

  if (!canManageUsers) {
    return (
      <>
        <PageMetaData title="Users" />
        <Alert variant="warning">Only administrators and managers can manage users.</Alert>
      </>
    )
  }

  return (
    <>
      <PageMetaData title={pageTitle} />
      <PageBreadcrumb subName="User Management" title={pageTitle} />
      <div className="d-flex flex-column flex-lg-row align-items-lg-center justify-content-between gap-3 mb-4">
        <div>
          <h4 className="mb-1">{pageTitle}</h4>

        </div>
        {isAdmin && (
          <Link to="/users/create" className="btn btn-primary text-nowrap">
            <IconifyIcon icon="bx:user-plus" className="me-1" />
            Add User
          </Link>
        )}
      </div>

      <Row className="g-3 mb-4">
        {directoryGroups.map((group) => (
          <Col sm={6} xl={3} key={group.label}>
            <Card className={`h-100 border shadow-sm ${roleFilter === group.role ? `border-${group.variant}` : 'border-light'}`}>
              <CardBody className="d-flex align-items-center justify-content-between gap-3 py-3">
                <div>
                  <div className="fw-semibold">{group.label}</div>
                  <div className="text-muted fs-13">{group.description}</div>
                  <div className={`fs-3 fw-semibold text-${group.variant}`}>{group.value}</div>
                </div>
                <Button type="button" size="sm" variant={roleFilter === group.role ? group.variant : `outline-${group.variant}`} onClick={() => setDirectoryGroup(group.role)}>
                  {roleFilter === group.role ? 'Showing' : 'View'}
                </Button>
              </CardBody>
            </Card>
          </Col>
        ))}
      </Row>

      <Card className="border-0 shadow-sm">
        <CardBody>
          {error && <Alert variant="danger">{error}</Alert>}
          {message && <Alert variant="success">{message}</Alert>}
          <Form className="rounded-3 border p-3 p-lg-4 mb-4" onSubmit={searchUsers}>
            <div className="d-flex flex-wrap align-items-start justify-content-between gap-3 mb-3">
              <div>
                <h5 className="mb-0">Find users</h5>

              </div>
            </div>
            <Row className="g-3 align-items-end">
              <Col sm={6} xl={4}>
                <Form.Label htmlFor="user-search">Search users</Form.Label>
                <InputGroup>
                  <InputGroup.Text><IconifyIcon icon="bx:search" /></InputGroup.Text>
                  <Form.Control id="user-search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Name, email, mobile, or role" />
                </InputGroup>
              </Col>
              <Col sm={6} xl={4}>
                <Form.Label htmlFor="department-filter">Department</Form.Label>
                <Form.Select id="department-filter" style={{ minWidth: 0 }} value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)}>
                  <option value="">All departments</option>
                  {departments.map((department) => (
                    <option value={department._id} key={department._id}>{department.name} ({department.code})</option>
                  ))}
                </Form.Select>
              </Col>
              <Col sm={6} xl={4}>
                <Form.Label htmlFor="manager-filter">Manager</Form.Label>
                <Form.Select id="manager-filter" style={{ minWidth: 0 }} value={managerFilter} onChange={(event) => setManagerFilter(event.target.value)}>
                  <option value="">All managers</option>
                  {managerOptions.map((manager) => (
                    <option value={manager._id} key={manager._id}>{manager.name}</option>
                  ))}
                </Form.Select>
              </Col>
              <Col sm={6} xl={4}>
                <Form.Label htmlFor="role-filter">Group</Form.Label>
                <Form.Select id="role-filter" style={{ minWidth: 0 }} value={roleFilter} onChange={(event) => setDirectoryGroup(event.target.value)}>
                  <option value="">All users</option>
                  <option value="director">Directors</option>
                  <option value="manager">Managers</option>
                  <option value="team-lead">Team leads</option>
                </Form.Select>
              </Col>
              <Col sm={6} xl={4}>
                <Form.Label htmlFor="status-filter">Status</Form.Label>
                <Form.Select id="status-filter" style={{ minWidth: 0 }} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                  <option value="">All statuses</option>
                  {statuses.map((status) => <option key={status} value={status}>{status}</option>)}
                </Form.Select>
              </Col>
            </Row>
            <div className="d-flex flex-wrap justify-content-end gap-2 mt-3">
              {hasFilters && <Button type="button" variant="outline-secondary" onClick={clearFilters}>Clear filters</Button>}
              <Button type="submit">Search</Button>
            </div>
          </Form>
          <div className="d-flex justify-content-between align-items-center pt-1 mb-3">
            <div>
              <h5 className="mb-0">Users directory</h5>
              <div className="text-muted fs-13">{visibleUsers.length} user{visibleUsers.length === 1 ? '' : 's'} found</div>
            </div>
            {loading && users.length ? <Spinner className="spinner-border-sm" tag="span" /> : null}
          </div>
          <p className="text-muted fs-13 d-lg-none mb-2">Scroll horizontally to see all user details and actions.</p>
          <div className="table-responsive" role="region" aria-label="Users directory" tabIndex={0}>
            <Table className="align-middle mb-0" style={{ minWidth: 900 }}>
              <thead>
                <tr>
                  <th>User</th>
                  <th style={{ minWidth: 170 }}>Role / Designation</th>
                  <th style={{ minWidth: 160 }}>Reports To / Team</th>
                  <th style={{ minWidth: 120 }}>Status</th>
                  <th style={{ minWidth: 250 }} className="text-end">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading && !users.length && (
                  <tr>
                    <td colSpan={5} className="text-center py-5">
                      <Spinner className="spinner-border-sm me-2" tag="span" />
                      <span className="text-muted">Loading data...</span>
                    </td>
                  </tr>
                )}
                {pageUsers.map((item) => (
                  <tr key={item._id}>
                    <td>
                      <div className="fw-medium">{item.name}</div>
                      <div className="text-muted fs-13">{item.email}</div>
                      <div className="text-muted fs-13">{item.phone || 'Mobile not added'}</div>
                      <div className="text-muted fs-13">{departments.find((department) => department._id === item.department)?.name || (item.department ? 'Inactive department' : 'No department assigned')}</div>
                    </td>
                    <td>
                      <Badge bg={roleBadge(item.role)}>{item.role}</Badge>
                      {item.designation && <div className="text-muted fs-13 mt-1">{item.designation}</div>}
                    </td>
                    <td>
                      {item.role === 'director' ? `${teamSize(item._id)} managers` : item.role === 'manager' ? `${teamSize(item._id)} team leads` : item.role === 'team-lead' ? `${teamSize(item._id)}/20 members` : managerName(item.manager)}
                    </td>
                    <td>
                      <Badge bg={statusBadge(item.status)}>{item.status}</Badge>
                    </td>
                    <td className="text-end">
                      <div className="d-inline-flex flex-nowrap align-items-center justify-content-end gap-2 text-nowrap">
                        {isAdmin && <Button size="sm" variant="outline-primary" type="button" disabled={item.status !== 'active' || !item.email || !!sendingWelcome} onClick={() => sendWelcomeEmail(item)} title={item.status !== 'active' ? 'Only active users can receive welcome emails' : 'Send welcome email'}><IconifyIcon icon="bx:envelope" className="me-1" />{sendingWelcome === item._id ? 'Queuing…' : 'Welcome email'}</Button>}
                        {isAdmin && item.role !== 'superadmin' && <Button size="sm" variant="outline-secondary" type="button" onClick={() => { setPasswordError(''); setPasswordUser(item) }}><IconifyIcon icon="bx:key" className="me-1" />Reset password</Button>}
                        {isAdmin && ['manager', 'team-lead'].includes(item.role) && (
                          <Link to={`/users/managers/${item._id}`} className="btn btn-sm btn-outline-secondary">
                            View Team
                          </Link>
                        )}
                        {item.role === 'superadmin' ? null : isAdmin ? <Link className="btn btn-sm btn-outline-primary" to={`/users/${item._id}/edit`}>
                          <IconifyIcon icon="bx:edit" className="me-1" />Edit
                        </Link> : <Button size="sm" variant="outline-primary" type="button" onClick={() => openEdit(item)}>
                          <IconifyIcon icon="bx:edit" className="me-1" />
                          Edit
                        </Button>}
                        <Button
                          size="sm"
                          variant={item.status === 'suspended' ? 'outline-success' : 'outline-danger'}
                          type="button"
                          disabled={['admin', 'superadmin'].includes(item.role)}
                          title={item.role === 'admin' ? 'The admin account must remain active' : undefined}
                          className="d-inline-flex align-items-center gap-1"
                          onClick={() => { if (window.confirm(`${item.status === 'suspended' ? 'Unlock' : 'Lock'} ${item.name}’s account?${item.status === 'suspended' ? '' : ' They will be signed out.'}`)) void updateUser(item._id, { status: item.status === 'suspended' ? 'active' : 'suspended' }) }}>
                          <IconifyIcon icon={item.status === 'suspended' ? 'bx:lock-open' : 'bx:lock'} />
                          {item.status === 'suspended' ? 'Unlock' : 'Lock'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!visibleUsers.length && !loading && (
                  <tr>
                    <td colSpan={5} className="text-center text-muted py-4">
                      {hasFilters ? 'No users match these filters' : 'No users found'}
                    </td>
                  </tr>
                )}
              </tbody>
            </Table>
          </div>
          {totalPages > 1 && <div className="d-flex align-items-center justify-content-end gap-2 mt-3"><Button variant="outline-secondary" size="sm" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</Button><span>Page {currentPage} of {totalPages}</span><Button variant="outline-secondary" size="sm" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Next</Button></div>}
        </CardBody>
      </Card>

      <Modal show={Boolean(editingUser)} onHide={closeEdit} centered>
        <Form onSubmit={saveEdit}>
          <Modal.Header closeButton>
            <Modal.Title>Edit User Information</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            {error && <Alert variant="danger" role="alert">{error}</Alert>}
            <Form.Group className="mb-3">
              <Form.Label>Name</Form.Label>
              <Form.Control required maxLength={120} value={editForm.name} onChange={(event) => setEditForm({ ...editForm, name: event.target.value })} />
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Email</Form.Label>
              <Form.Control required type="email" maxLength={254} disabled={!isAdmin} value={editForm.email} onChange={(event) => setEditForm({ ...editForm, email: event.target.value })} />
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Mobile Number</Form.Label>
              <div className="input-group"><span className="input-group-text">+91</span><Form.Control required type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} disabled={!isAdmin} value={editForm.phone} onChange={(event) => setEditForm({ ...editForm, phone: mobileDigits(event.target.value) })} placeholder="9876543210" title="Enter a 10-digit mobile number starting with 6–9" /></div>
              <Form.Text className="text-muted">Enter 10 digits starting with 6–9.</Form.Text>
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Designation</Form.Label>
              <Form.Control maxLength={120} value={editForm.designation} onChange={(event) => setEditForm({ ...editForm, designation: event.target.value })} placeholder="e.g. Finance Controller" />
            </Form.Group>
            {isAdmin && editForm.role !== 'director' && <Form.Group className="mb-3" controlId="edit-user-department">
              <Form.Label>Department</Form.Label>
              <Form.Select value={editForm.department} onChange={(event) => setEditForm({ ...editForm, department: event.target.value })}>
                <option value="">No department assigned</option>
                {editForm.department && !departments.some((department) => department._id === editForm.department) && <option value={editForm.department}>Previously assigned department (inactive)</option>}
                {departments.map((department) => <option key={department._id} value={department._id}>{department.name} ({department.code})</option>)}
              </Form.Select>
              <Form.Text className="text-muted">Department assignment does not change reporting relationships or project access.</Form.Text>
            </Form.Group>}
            <Form.Group className="mb-3">
              <Form.Label>Role</Form.Label>
              <Form.Select
                value={editForm.role}
                disabled={Boolean(editingUser && privilegedRoles.includes(editingUser.role))}
                onChange={(event) => setEditForm({ ...editForm, role: event.target.value as UserType['role'], manager: '', additionalDirectors: [], reportingTo: [] })}>
                {(editingUser ? editableRoles(editingUser) : ['sales']).map((role) => (
                  <option key={role} value={role}>
                    {roles.find((item) => item.name === role)?.label || role}
                  </option>
                ))}
              </Form.Select>
            </Form.Group>
            {!isAdmin && !nonReportingRoles.includes(editForm.role) && !(isDirector && editForm.role === 'manager') && !(isManager && editForm.role === 'team-lead') && (
              <Form.Group className="mb-3">
                <Form.Label>{reportingLabel}</Form.Label>
                <Form.Select value={editForm.manager} onChange={(event) => setEditForm({ ...editForm, manager: event.target.value })}>
                  <option value="">{editForm.role === 'manager' ? 'Select a director' : editForm.role === 'team-lead' ? 'Select a manager' : 'No team lead assigned'}</option>
                  {reportingUsers.filter((reportingUser) => reportingUser._id !== editingUser?._id).map((reportingUser) => (
                    <option key={reportingUser._id} value={reportingUser._id}>
                      {reportingUser.name} ({teamSize(reportingUser._id)}/20)
                    </option>
                  ))}
                </Form.Select>
              </Form.Group>
            )}
            {editForm.role === 'manager' && !isAdmin && !isDirector && (
              <Form.Group className="mb-3">
                <Form.Label>Additional Directors</Form.Label>
                <Form.Select
                  multiple
                  value={editForm.additionalDirectors}
                  onChange={(event) => setEditForm({ ...editForm, additionalDirectors: Array.from(event.currentTarget.selectedOptions, (option) => option.value) })}>
                  {reportingUsers.filter((director) => director._id !== editForm.manager).map((director) => (
                    <option key={director._id} value={director._id}>{director.name}</option>
                  ))}
                </Form.Select>
                <Form.Text className="text-muted">Optional Directors with access to this manager and their reporting branch.</Form.Text>
              </Form.Group>
            )}
            {isAdmin && !privilegedRoles.includes(editForm.role) && (
              <Form.Group className="mb-3">
                <Form.Label>Reports to</Form.Label>
                <Form.Select
                  multiple
                  value={editForm.reportingTo}
                  onChange={(event) => setEditForm({ ...editForm, reportingTo: Array.from(event.currentTarget.selectedOptions, (option) => option.value) })}>
                  {users.filter((person) => person._id !== editingUser?._id).map((person) => (
                    <option key={person._id} value={person._id}>{person.name} ({person.role})</option>
                  ))}
                </Form.Select>
                <Form.Text className="text-muted">Select one or more direct reporting relationships.</Form.Text>
              </Form.Group>
            )}
            <Form.Group className="mb-3">
              <Form.Label>Status</Form.Label>
              <Form.Select value={editForm.status} onChange={(event) => setEditForm({ ...editForm, status: event.target.value as UserType['status'] })}>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </Form.Select>
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Timezone</Form.Label>
              <Form.Control value={editForm.timezone} onChange={(event) => setEditForm({ ...editForm, timezone: event.target.value })} />
            </Form.Group>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="outline-secondary" type="button" onClick={closeEdit}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              <IconifyIcon icon="bx:save" className="me-1" />
              Save Changes
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>
      <Modal show={Boolean(passwordUser)} onHide={passwordSaving ? undefined : closePasswordModal} centered>
        <Form onSubmit={resetPassword}>
          <Modal.Header closeButton={!passwordSaving}><Modal.Title>Reset password</Modal.Title></Modal.Header>
          <Modal.Body>
            <p className="text-muted">Set a new password for <strong>{passwordUser?.name}</strong>. Existing sessions will be signed out. Share the password securely.</p>
            <Form.Group className="mb-3" controlId="admin-new-password"><Form.Label>New password</Form.Label><Form.Control type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /><Form.Text className="text-muted">Use 8 to 128 characters.</Form.Text></Form.Group>
            <Form.Group controlId="admin-confirm-password"><Form.Label>Confirm password</Form.Label><Form.Control type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={confirmPassword} onChange={(event) => { setConfirmPassword(event.target.value); setPasswordError('') }} isInvalid={Boolean(passwordError)} /><Form.Control.Feedback type="invalid">{passwordError}</Form.Control.Feedback></Form.Group>
          </Modal.Body>
          <Modal.Footer><Button variant="outline-secondary" type="button" onClick={closePasswordModal} disabled={passwordSaving}>Cancel</Button><Button type="submit" disabled={passwordSaving}>{passwordSaving ? 'Saving…' : 'Change password'}</Button></Modal.Footer>
        </Form>
      </Modal>
    </>
  )
}

export default UsersPage
