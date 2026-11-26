import PageMetaData from '@/components/PageTitle'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import { useAuthContext } from '@/context/useAuthContext'
import { apiFetch } from '@/helpers/api'
import { type CreateUserPayload, useUserManagementStore } from '@/store/userManagementStore'
import { useAuthStore } from '@/store/authStore'
import type { UserType } from '@/types/auth'
import { FormEvent, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, InputGroup, Modal, Row } from 'react-bootstrap'

const privilegedRoles = ['superadmin', 'admin']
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
  password: '',
  role: 'sales',
  manager: '',
  additionalDirectors: [],
  reportingTo: [],
  status: 'active',
  timezone: 'UTC',
}

const CreateUserPage = () => {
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
  const [addDepartment, setAddDepartment] = useState(false)
  const [departmentName, setDepartmentName] = useState('')
  const [departmentCode, setDepartmentCode] = useState('')
  const isAdmin = user?.role === 'superadmin' || user?.role === 'admin'
  const canManageUsers = isAdmin
  const pageTitle = 'Create User'
  const createRoles = useMemo(() => {
    const roleNames = [...new Set([...standardCreatableRoles, ...roles.map((role) => role.name)])]
    return roleNames.filter((role) => !privilegedRoles.includes(role))
  }, [roles])
  const selectableLeadershipRoles = createRoles.filter((role) => leadershipRoles.includes(role))
  const selectableTeamRoles = createRoles.filter((role) => !leadershipRoles.includes(role))
  const reportingRole = form.role === 'manager' ? 'director' : form.role === 'team-lead' ? 'manager' : 'team-lead'
  const reportingUsers = users.filter((item) => item.role === reportingRole && item.status === 'active')
  const reportingLabel = form.role === 'manager' ? 'Reporting Director' : form.role === 'team-lead' ? 'Reporting Manager' : 'Team Lead'
  const canSelectReportingUser = isAdmin && !nonReportingRoles.includes(form.role)

  useEffect(() => {
    if (canManageUsers) Promise.all([fetchUsers(), fetchRoles()]).catch((e) => setError(e instanceof Error ? e.message : 'Unable to load users'))
    else clearUsers()
  }, [canManageUsers, clearUsers, fetchRoles, fetchUsers])

  useEffect(() => {
    if (createRoles.length && !createRoles.includes(form.role)) setForm((value) => ({ ...value, role: createRoles.includes('sales') ? 'sales' : createRoles[0] }))
  }, [createRoles, form.role])

  const createRole = async () => {
    setError('')
    setMessage('')
    setRoleSaving(true)
    try {
      const role = await createRoleInStore(newRole)
      setForm((value) => ({ ...value, role: role.name, manager: '', additionalDirectors: [], reportingTo: [] }))
      setAddDepartment(false)
      setDepartmentName('')
      setDepartmentCode('')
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

    if (addDepartment && (!departmentName.trim() || !departmentCode.trim())) {
      setError('Enter both a department name and code')
      return
    }
    if (addDepartment && form.status !== 'active') {
      setError('The manager must be active to create a department')
      return
    }

    setSaving(true)
    try {
      const payload: CreateUserPayload = {
        ...form,
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim(),
        manager: form.manager || undefined,
        reportingTo: undefined,
      }
      const createdUser = await createUserInStore(payload)
      let departmentCreated = false
      if (addDepartment && form.role === 'manager') {
        try {
          if (!token) throw new Error('Please sign in again before creating a department')
          await apiFetch('/projects/departments', {
            method: 'POST',
            token,
            body: JSON.stringify({ name: departmentName.trim(), code: departmentCode.trim(), manager: createdUser._id }),
          })
          departmentCreated = true
        } catch (cause) {
          setForm(emptyForm)
          setAddDepartment(false)
          setDepartmentName('')
          setDepartmentCode('')
          setMessage(`${createdUser.name} was created successfully.`)
          setError(`The manager was created, but the department was not: ${cause instanceof Error ? cause.message : 'Unable to create department'}`)
          return
        }
      }
      setForm(emptyForm)
      setAddDepartment(false)
      setDepartmentName('')
      setDepartmentCode('')
      setMessage(departmentCreated ? 'Manager and department created successfully' : 'User created')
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
      <Card className="border-0 shadow-sm">
        <CardBody className="p-3 p-lg-4">
          <div className="d-flex align-items-center justify-content-between gap-3 mb-4">
            <div>
              <h4 className="card-title mb-1">{pageTitle}</h4>
              <p className="text-muted mb-0">Create Directors, Managers, Team Leads, or team members. The reporting person is required where applicable.</p>
            </div>
            <IconifyIcon icon="bx:user-plus" className="fs-28 text-primary" />
          </div>
          {(error || storeError) && <Alert variant="danger">{error || storeError}</Alert>}
          {message && <Alert variant="success">{message}</Alert>}
          <Form onSubmit={createUser}>
            <Row className="g-3">
              <Col md={canSelectReportingUser ? 6 : 12}>
                <Form.Group>
                  <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                    <Form.Label className="mb-0">Account type</Form.Label>
                    <Button type="button" size="sm" variant="outline-primary" onClick={() => setShowNewRoleModal(true)}>
                      <IconifyIcon icon="bx:plus" className="me-1" />
                      Add account type
                    </Button>
                  </div>
                  <Form.Select value={form.role} onChange={(event) => {
                    setForm({ ...form, role: event.target.value as UserType['role'], manager: '', additionalDirectors: [], reportingTo: [] })
                    setAddDepartment(false)
                    setDepartmentName('')
                    setDepartmentCode('')
                  }}>
                    {!!selectableLeadershipRoles.length && <optgroup label="Leadership">{selectableLeadershipRoles.map((role) => <option key={role} value={role}>{roles.find((item) => item.name === role)?.label || roleLabel(role)}</option>)}</optgroup>}
                    {!!selectableTeamRoles.length && <optgroup label="Team members">{selectableTeamRoles.map((role) => <option key={role} value={role}>{roles.find((item) => item.name === role)?.label || roleLabel(role)}</option>)}</optgroup>}
                  </Form.Select>
                  <Form.Text className="text-muted">Select the role first. Reporting and department options update automatically.</Form.Text>
                </Form.Group>
              </Col>
              {canSelectReportingUser && (
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>{reportingLabel}</Form.Label>
                    <Form.Select required value={form.manager} onChange={(event) => setForm({ ...form, manager: event.target.value, reportingTo: [] })}>
                      <option value="">Select {reportingRole === 'team-lead' ? 'a team lead' : `a ${reportingRole}`}</option>
                      {reportingUsers.map((reportingUser) => <option key={reportingUser._id} value={reportingUser._id}>{reportingUser.name}</option>)}
                    </Form.Select>
                    <Form.Text className="text-muted">
                      {form.role === 'manager' ? 'This manager will report to the selected director.' : form.role === 'team-lead' ? 'This team lead will report to the selected manager.' : 'This user will report to the selected team lead.'}
                    </Form.Text>
                  </Form.Group>
                </Col>
              )}
              <Col md={6}>
                <Form.Group>
                  <Form.Label>Name</Form.Label>
                  <Form.Control required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group>
                  <Form.Label>Designation</Form.Label>
                  <Form.Control value={form.designation} onChange={(event) => setForm({ ...form, designation: event.target.value })} placeholder="e.g. Finance Controller" />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group>
                  <Form.Label>Email</Form.Label>
                  <Form.Control required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group>
                  <Form.Label>Mobile Number</Form.Label>
                  <Form.Control required type="tel" inputMode="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="10-digit mobile number" />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group>
                  <Form.Label>Initial Password</Form.Label>
                  <Form.Control required type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
                  <Form.Text className="text-muted">Share it only through an approved channel. The welcome email contains a secure password-change link.</Form.Text>
                </Form.Group>
              </Col>
              {form.role === 'manager' && isAdmin && (
                <Col xs={12}>
                  <Form.Group>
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
              {isAdmin && form.role === 'manager' && (
                <Col xs={12}>
                  <Form.Check
                    type="switch"
                    id="create-manager-department"
                    label="Create a department for this manager"
                    checked={addDepartment}
                    onChange={(event) => setAddDepartment(event.target.checked)}
                  />
                  {addDepartment && (
                    <Row className="g-3 mt-1">
                      <Col md={6}>
                        <Form.Group>
                          <Form.Label>Department name</Form.Label>
                          <Form.Control required value={departmentName} onChange={(event) => setDepartmentName(event.target.value)} placeholder="e.g. Sales North" />
                        </Form.Group>
                      </Col>
                      <Col md={6}>
                        <Form.Group>
                          <Form.Label>Department code</Form.Label>
                          <Form.Control required value={departmentCode} onChange={(event) => setDepartmentCode(event.target.value)} placeholder="e.g. SALES-N" />
                        </Form.Group>
                      </Col>
                      <Col xs={12}>
                        <Form.Text className="text-muted">The new department will be assigned to the manager after the user account is created. The manager must be active.</Form.Text>
                      </Col>
                    </Row>
                  )}
                </Col>
              )}
              <Col md={6}>
                <Form.Group>
                  <Form.Label>Status</Form.Label>
                  <Form.Select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as UserType['status'] })}>
                    {statuses.map((status) => <option key={status} value={status}>{status}</option>)}
                  </Form.Select>
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group>
                  <Form.Label>Timezone</Form.Label>
                  <Form.Control value={form.timezone} onChange={(event) => setForm({ ...form, timezone: event.target.value })} />
                </Form.Group>
              </Col>
            </Row>

            <div className="d-flex justify-content-end mt-4">
              <Button type="submit" disabled={loading || saving}>
                <IconifyIcon icon="bx:user-plus" className="me-1" />
                {saving ? 'Creating...' : 'Create User'}
              </Button>
            </div>
          </Form>
        </CardBody>
      </Card>

      <Modal show={showNewRoleModal} onHide={() => setShowNewRoleModal(false)} centered>
        <Modal.Header closeButton>
          <Modal.Title>Add account type</Modal.Title>
        </Modal.Header>
        <Modal.Body>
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
                    <Form.Control value={editingRoleLabel} onChange={(event) => setEditingRoleLabel(event.target.value)} />
                    <Button type="button" size="sm" onClick={updateRole} disabled={!editingRoleLabel.trim() || roleSaving}>Save</Button>
                    <Button type="button" size="sm" variant="outline-secondary" onClick={() => { setEditingRoleId(''); setEditingRoleLabel('') }}>Cancel</Button>
                  </InputGroup>
                ) : (
                  <>
                    <div>
                      <div className="fw-medium">{role.label}</div>
                      <div className="text-muted fs-13">{role.name}{role.system ? ' · Built-in' : ''}</div>
                    </div>
                    {!role.system && (
                      <div className="d-flex gap-1">
                        <Button type="button" size="sm" variant="outline-primary" onClick={() => { setEditingRoleId(role._id); setEditingRoleLabel(role.label); setConfirmDeleteRoleId('') }}>Edit</Button>
                        {confirmDeleteRoleId === role._id ? (
                          <>
                            <Button type="button" size="sm" variant="danger" onClick={() => deleteRole(role._id)} disabled={roleSaving}>Delete</Button>
                            <Button type="button" size="sm" variant="outline-secondary" onClick={() => setConfirmDeleteRoleId('')}>Cancel</Button>
                          </>
                        ) : <Button type="button" size="sm" variant="outline-danger" onClick={() => setConfirmDeleteRoleId(role._id)}>Delete</Button>}
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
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
