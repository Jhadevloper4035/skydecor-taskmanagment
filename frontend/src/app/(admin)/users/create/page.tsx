import PageMetaData from '@/components/PageTitle'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import { useAuthContext } from '@/context/useAuthContext'
import { apiFetch } from '@/helpers/api'
import { type CreateUserPayload, useUserManagementStore } from '@/store/userManagementStore'
import { useAuthStore } from '@/store/authStore'
import type { UserType } from '@/types/auth'
import { FormEvent, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, InputGroup, Modal, Row } from 'react-bootstrap'
import { useNavigate, useParams } from 'react-router-dom'

const privilegedRoles = ['admin']
const nonReportingRoles = [...privilegedRoles, 'director']
const statuses = ['active', 'inactive', 'invited', 'suspended'] as const
const leadershipRoles = ['director', 'manager', 'team-lead']
const standardCreatableRoles = ['director', 'manager', 'team-lead', 'sales', 'procurement', 'manufacturing', 'production', 'digital', 'audit']
const roleLabel = (role: string) => role.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ')

const emptyForm: CreateUserPayload = {
  name: '',
  email: '',
  phone: '',
  designation: '',
  role: '',
  manager: '',
  additionalDirectors: [],
  reportingTo: [],
  status: 'active',
  timezone: 'UTC',
}

const CreateUserPage = () => {
  const { userId } = useParams()
  const navigate = useNavigate()
  const { user } = useAuthContext()
  const token = useAuthStore((state) => state.token)
  const loading = useUserManagementStore((state) => state.loading)
  const storeError = useUserManagementStore((state) => state.error)
  const clearUsers = useUserManagementStore((state) => state.clearUsers)
  const fetchUsers = useUserManagementStore((state) => state.fetchUsers)
  const users = useUserManagementStore((state) => state.users)
  const roles = useUserManagementStore((state) => state.roles)
  const fetchRoles = useUserManagementStore((state) => state.fetchRoles)
  const createRoleInStore = useUserManagementStore((state) => state.createRole)
  const updateRoleInStore = useUserManagementStore((state) => state.updateRole)
  const deleteRoleInStore = useUserManagementStore((state) => state.deleteRole)
  const createUserInStore = useUserManagementStore((state) => state.createUser)
  const updateUserInStore = useUserManagementStore((state) => state.updateUser)
  const [originalUser, setOriginalUser] = useState<UserType | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [newRole, setNewRole] = useState('')
  const [showNewRoleModal, setShowNewRoleModal] = useState(false)
  const [editingRoleId, setEditingRoleId] = useState('')
  const [editingRoleLabel, setEditingRoleLabel] = useState('')
  const [confirmDeleteRoleId, setConfirmDeleteRoleId] = useState('')
  const [roleSaving, setRoleSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [departments, setDepartments] = useState<{ _id: string; name: string; code: string }[]>([])
  const isAdmin = user?.role === 'admin'
  const canManageUsers = isAdmin
  const pageTitle = userId ? 'Edit User' : 'Create User'
  const createRoles = useMemo(() => {
    const roleNames = [...new Set([...standardCreatableRoles, ...roles.map((role) => role.name)])]
    return roleNames.filter((role) => !privilegedRoles.includes(role))
  }, [roles])
  const selectableLeadershipRoles = createRoles.filter((role) => leadershipRoles.includes(role))
  const selectableTeamRoles = createRoles.filter((role) => !leadershipRoles.includes(role))
  const reportingRole = form.role === 'manager' ? 'director' : form.role === 'team-lead' ? 'manager' : 'team-lead'
  const reportingUsers = users.filter((item) => item.role === reportingRole && item.status === 'active')
  const reportingLabel = form.role === 'manager' ? 'Reporting Director' : form.role === 'team-lead' ? 'Reporting Manager' : 'Team Lead'
  const canSelectReportingUser = isAdmin && Boolean(form.role) && !nonReportingRoles.includes(form.role)

  useEffect(() => {
    if (canManageUsers) Promise.all([fetchUsers(), fetchRoles()]).catch((e) => setError(e instanceof Error ? e.message : 'Unable to load users'))
    else clearUsers()
  }, [canManageUsers, clearUsers, fetchRoles, fetchUsers])

  useEffect(() => {
    if (canManageUsers && token) apiFetch<{ data: { _id: string; name: string; code: string }[] }>('/projects/departments', { token })
      .then((result) => setDepartments(result.data))
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load departments'))
  }, [canManageUsers, token])

  useEffect(() => {
    if (!userId || !token || !canManageUsers) return
    apiFetch<{ data: UserType }>(`/users/${userId}`, { token }).then(({ data }) => {
      setOriginalUser(data)
      setForm({ ...emptyForm, name: data.name, email: data.email, phone: data.phone || '', designation: data.designation || '', role: data.role, manager: data.manager || '', department: data.department || '', additionalDirectors: data.additionalDirectors || [], status: data.status, timezone: data.timezone || 'UTC' })
    }).catch((e) => setError(e instanceof Error ? e.message : 'Unable to load user'))
  }, [userId, token, canManageUsers])

  useEffect(() => {
    if (createRoles.length && form.role && form.role !== 'admin' && !createRoles.includes(form.role)) setForm((value) => ({ ...value, role: createRoles.includes('sales') ? 'sales' : createRoles[0] }))
  }, [createRoles, form.role])

  const createRole = async () => {
    setError('')
    setMessage('')
    setRoleSaving(true)
    try {
      const role = await createRoleInStore(newRole)
      setForm((value) => ({ ...value, role: role.name, manager: '', additionalDirectors: [], reportingTo: [] }))
      setNewRole('')
      setShowNewRoleModal(false)
      setMessage('Role created')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to create role')
    } finally {
      setRoleSaving(false)
    }
  }

  const updateRole = async () => {
    if (!editingRoleId || !editingRoleLabel.trim()) return
    setError('')
    setMessage('')
    setRoleSaving(true)
    try {
      await updateRoleInStore(editingRoleId, editingRoleLabel.trim())
      setEditingRoleId('')
      setEditingRoleLabel('')
      setMessage('Account type updated')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to update account type')
    } finally {
      setRoleSaving(false)
    }
  }

  const deleteRole = async (id: string) => {
    setError('')
    setMessage('')
    setRoleSaving(true)
    try {
      await deleteRoleInStore(id)
      if (form.role === roles.find((role) => role._id === id)?.name) setForm((value) => ({ ...value, role: 'sales', manager: '' }))
      setConfirmDeleteRoleId('')
      setMessage('Account type deleted')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to delete account type')
    } finally {
      setRoleSaving(false)
    }
  }

  const createUser = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setMessage('')

    setSaving(true)
    try {
      const payload: CreateUserPayload = {
        ...form,
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim(),
        manager: form.manager || undefined,
        department: form.department || undefined,
        reportingTo: undefined,
      }
      if (userId) {
        if (!originalUser) throw new Error('User details have not loaded')
        await updateUserInStore(userId, { name: payload.name, email: payload.email, phone: payload.phone, designation: payload.designation, ...(payload.role !== originalUser.role ? { role: payload.role } : {}), ...(payload.manager !== (originalUser.manager || undefined) ? { manager: payload.manager || null } : {}), additionalDirectors: payload.additionalDirectors, status: payload.status, timezone: payload.timezone, ...(payload.department !== (originalUser.department || undefined) ? { department: payload.department || null } : {}) })
        navigate('/users')
        return
      }
      const result = await createUserInStore(payload)
      setForm(emptyForm)
      setMessage(result.meta.welcomeEmailQueued ? 'User created. Welcome email queued; delivery is not guaranteed.' : 'User created. Welcome email was not queued. Activate the account and configure email if needed, then send the welcome email from Users.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to create user')
    } finally {
      setSaving(false)
    }
  }

  if (!canManageUsers) {
    return (
      <>
        <PageMetaData title="Create User" />
        <Alert variant="warning">Only administrators can create users.</Alert>
      </>
    )
  }

  return (
    <>
      <PageMetaData title={pageTitle} />
      <PageBreadcrumb subName="User Management" title={pageTitle} />
      <Card className="border-0 shadow-sm">
        <CardBody className="p-3 p-lg-4">
          <div className="d-flex flex-wrap align-items-start justify-content-between gap-3 mb-4">
            <div>
              <h4 className="card-title mb-1">{pageTitle}</h4>
              <p className="text-muted mb-0">{userId ? 'Update the user’s account and reporting details.' : 'The user will set their password using the welcome email.'}</p>
            </div>
            <Button type="button" size="sm" variant="outline-primary" onClick={() => setShowNewRoleModal(true)}>
              <IconifyIcon icon="bx:plus" className="me-1" />
              Manage account types
            </Button>
          </div>
          {(error || storeError) && <Alert variant="danger">{error || storeError}</Alert>}
          {message && <Alert variant="success">{message}</Alert>}
          <Form onSubmit={createUser}>
            <Row className="g-3">
              <Col xs={12}>
                <h5 className="mb-0">Account and reporting</h5>
              </Col>
              <Col md={canSelectReportingUser ? 6 : 12}>
                <Form.Group controlId="create-user-role">
                  <Form.Label>Account type</Form.Label>
                  <Form.Select required value={form.role} disabled={originalUser?.role === 'admin'} onChange={(event) => {
                    setForm({ ...form, role: event.target.value as UserType['role'], manager: '', additionalDirectors: [], reportingTo: [] })
                  }}>
                    <option value="">Select user type</option>
                    {originalUser?.role === 'admin' && <option value="admin">Admin</option>}
                    {!!selectableLeadershipRoles.length && <optgroup label="Leadership">{selectableLeadershipRoles.map((role) => <option key={role} value={role}>{roles.find((item) => item.name === role)?.label || roleLabel(role)}</option>)}</optgroup>}
                    {!!selectableTeamRoles.length && <optgroup label="Team members">{selectableTeamRoles.map((role) => <option key={role} value={role}>{roles.find((item) => item.name === role)?.label || roleLabel(role)}</option>)}</optgroup>}
                  </Form.Select>
                </Form.Group>
              </Col>
              {canSelectReportingUser && (
                <Col md={6}>
                  <Form.Group controlId="create-user-manager">
                    <Form.Label>{reportingLabel}</Form.Label>
                    <Form.Select required value={form.manager} onChange={(event) => setForm({ ...form, manager: event.target.value, reportingTo: [] })}>
                      <option value="">Select {reportingRole === 'team-lead' ? 'a team lead' : `a ${reportingRole}`}</option>
                      {reportingUsers.filter((reportingUser) => reportingUser._id !== userId).map((reportingUser) => <option key={reportingUser._id} value={reportingUser._id}>{reportingUser.name}</option>)}
                    </Form.Select>
                  </Form.Group>
                </Col>
              )}
              {isAdmin && form.role && form.role !== 'admin' && (
                <Col md={6}><Form.Group controlId="create-user-department"><Form.Label>Department (optional)</Form.Label><Form.Select value={form.department || ''} onChange={(event) => setForm({ ...form, department: event.target.value })}><option value="">No department assigned</option>{form.department && !departments.some((department) => department._id === form.department) && <option value={form.department}>Previously assigned department (inactive)</option>}{departments.map((department) => <option key={department._id} value={department._id}>{department.name} ({department.code})</option>)}</Form.Select></Form.Group></Col>
              )}
              <Col xs={12} className="pt-2">
                <hr className="my-2" />
                <h5 className="mb-0">User details</h5>
              </Col>
              <Col md={6}>
                <Form.Group controlId="create-user-name">
                  <Form.Label>Name</Form.Label>
                  <Form.Control required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group controlId="create-user-designation">
                  <Form.Label>Designation</Form.Label>
                  <Form.Control value={form.designation} onChange={(event) => setForm({ ...form, designation: event.target.value })} placeholder="e.g. Finance Controller" />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group controlId="create-user-email">
                  <Form.Label>Email</Form.Label>
                  <Form.Control required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group controlId="create-user-phone">
                  <Form.Label>Mobile Number</Form.Label>
                  <Form.Control required type="tel" inputMode="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="10-digit mobile number" />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group controlId="create-user-status">
                  <Form.Label>Status</Form.Label>
                  <Form.Select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as UserType['status'] })}>
                    {statuses.map((status) => <option key={status} value={status}>{status}</option>)}
                  </Form.Select>
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group controlId="create-user-timezone">
                  <Form.Label>Timezone</Form.Label>
                  <Form.Control value={form.timezone} onChange={(event) => setForm({ ...form, timezone: event.target.value })} />
                </Form.Group>
              </Col>
              {form.role === 'manager' && isAdmin && (
                <Col xs={12}>
                  <Form.Group controlId="create-user-additional-directors">
                    <Form.Label>Additional Directors</Form.Label>
                    <Form.Select
                      multiple
                      value={form.additionalDirectors || []}
                      onChange={(event) => setForm({ ...form, additionalDirectors: Array.from(event.currentTarget.selectedOptions, (option) => option.value) })}>
                      {reportingUsers.filter((director) => director._id !== form.manager).map((director) => <option key={director._id} value={director._id}>{director.name}</option>)}
                    </Form.Select>
                    <Form.Text className="text-muted">Optional additional directors who should see this manager&apos;s reporting branch.</Form.Text>
                  </Form.Group>
                </Col>
              )}
            </Row>

            <div className="d-flex justify-content-end mt-4">
              <Button type="submit" disabled={loading || saving || Boolean(userId && !originalUser)}>
                <IconifyIcon icon="bx:user-plus" className="me-1" />
                {saving ? 'Saving...' : pageTitle}
              </Button>
            </div>
          </Form>
        </CardBody>
      </Card>

      <Modal show={showNewRoleModal} onHide={() => setShowNewRoleModal(false)} centered>
        <Modal.Header closeButton>
          <Modal.Title>Manage account types</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {error && <Alert variant="danger" role="alert">{error}</Alert>}
          {message && <Alert variant="success" role="status">{message}</Alert>}
          <Form.Label htmlFor="new-account-type">Account type name</Form.Label>
          <InputGroup>
            <Form.Control
              id="new-account-type"
              autoFocus
              value={newRole}
              onChange={(event) => setNewRole(event.target.value)}
              placeholder="e.g. Dispatch, Quality Control"
            />
          </InputGroup>
          <Form.Text className="text-muted">Use letters, numbers, spaces, or hyphens. The new type will be selected automatically.</Form.Text>
          <hr />
          <h6 className="mb-2">Account types</h6>
          <div className="border rounded overflow-auto" style={{ maxHeight: 260 }}>
            {roles.map((role) => (
              <div className="d-flex align-items-center justify-content-between gap-2 border-bottom p-2" key={role._id}>
                {editingRoleId === role._id ? (
                  <InputGroup>
                    <Form.Control aria-label={`Edit ${role.label} display name`} maxLength={120} value={editingRoleLabel} onChange={(event) => setEditingRoleLabel(event.target.value)} />
                    <Button type="button" size="sm" onClick={updateRole} disabled={!editingRoleLabel.trim() || roleSaving}>Save</Button>
                    <Button type="button" size="sm" variant="outline-secondary" onClick={() => { setEditingRoleId(''); setEditingRoleLabel('') }}>Cancel</Button>
                  </InputGroup>
                ) : (
                  <>
                    <div>
                      <div className="fw-medium">{role.label}</div>
                      <div className="text-muted fs-13">{role.name}{role.system ? ' · Built-in' : ''}</div>
                    </div>
                    <div className="d-flex gap-1">
                      <Button type="button" size="sm" variant="outline-primary" onClick={() => { setError(''); setMessage(''); setEditingRoleId(role._id); setEditingRoleLabel(role.label); setConfirmDeleteRoleId('') }}>Edit</Button>
                      {!role.system && (confirmDeleteRoleId === role._id ? (
                          <>
                            <Button type="button" size="sm" variant="danger" onClick={() => deleteRole(role._id)} disabled={roleSaving}>Delete</Button>
                            <Button type="button" size="sm" variant="outline-secondary" onClick={() => setConfirmDeleteRoleId('')}>Cancel</Button>
                          </>
                        ) : <Button type="button" size="sm" variant="outline-danger" onClick={() => { setError(''); setMessage(''); setConfirmDeleteRoleId(role._id) }}>Delete</Button>)}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
          <Form.Text className="text-muted">Built-in account types can be renamed for display but cannot be deleted. Reassign users before deleting a custom type.</Form.Text>
        </Modal.Body>
        <Modal.Footer>
          <Button type="button" variant="outline-secondary" onClick={() => setShowNewRoleModal(false)}>Cancel</Button>
          <Button type="button" onClick={createRole} disabled={!newRole.trim() || loading || roleSaving}>
            <IconifyIcon icon="bx:plus" className="me-1" />
            Add account type
          </Button>
        </Modal.Footer>
      </Modal>
    </>
  )
}

export default CreateUserPage
