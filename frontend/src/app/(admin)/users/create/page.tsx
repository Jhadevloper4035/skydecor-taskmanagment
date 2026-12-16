import PageMetaData from '@/components/PageTitle'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import { useAuthContext } from '@/context/useAuthContext'
import { apiFetch } from '@/helpers/api'
import { indianMobilePattern, mobileDigits } from '@/helpers/phone'
import { type CreateUserPayload, useUserManagementStore } from '@/store/userManagementStore'
import { useAuthStore } from '@/store/authStore'
import type { UserType } from '@/types/auth'
import { FormEvent, useEffect, useState } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, Row } from 'react-bootstrap'
import { useNavigate, useParams } from 'react-router-dom'
import { toast } from 'react-toastify'

const privilegedRoles = ['admin']
const nonReportingRoles = [...privilegedRoles, 'director']
const statuses = ['active', 'inactive', 'invited', 'suspended'] as const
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
  const clearUsers = useUserManagementStore((state) => state.clearUsers)
  const fetchUsers = useUserManagementStore((state) => state.fetchUsers)
  const users = useUserManagementStore((state) => state.users)
  const roles = useUserManagementStore((state) => state.roles)
  const fetchRoles = useUserManagementStore((state) => state.fetchRoles)
  const createUserInStore = useUserManagementStore((state) => state.createUser)
  const updateUserInStore = useUserManagementStore((state) => state.updateUser)
  const [originalUser, setOriginalUser] = useState<UserType | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [rolesLoading, setRolesLoading] = useState(true)
  const [departments, setDepartments] = useState<{ _id: string; name: string; code: string }[]>([])
  const isAdmin = ['admin', 'superadmin'].includes(user?.role || '')
  const isSuperadmin = user?.role === 'superadmin'
  const adminAlreadyExists = users.some((item) => item.role === 'admin' && item._id !== userId)
  const canManageUsers = isAdmin || isSuperadmin
  const pageTitle = userId ? 'Edit User' : 'Create User'
  const reportingRole = form.role === 'manager' ? 'director' : form.role === 'team-lead' ? 'manager' : 'team-lead'
  const reportingUsers = users.filter((item) => item.role === reportingRole && item.status === 'active')
  const reportingLabel = form.role === 'manager' ? 'Reporting Director' : form.role === 'team-lead' ? 'Reporting Manager' : 'Team Lead'
  const canSelectReportingUser = canManageUsers && Boolean(form.role) && !nonReportingRoles.includes(form.role)

  useEffect(() => {
    if (!canManageUsers) return
    let active = true
    setRolesLoading(true)
    fetchRoles().catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load account types') })
      .finally(() => { if (active) setRolesLoading(false) })
    return () => { active = false }
  }, [canManageUsers, fetchRoles])

  useEffect(() => {
    if (canManageUsers) fetchUsers().catch((e) => setError(e instanceof Error ? e.message : 'Unable to load users'))
    else clearUsers()
  }, [canManageUsers, clearUsers, fetchUsers])

  useEffect(() => {
    if (canManageUsers && token) apiFetch<{ data: { _id: string; name: string; code: string }[] }>('/projects/departments', { token })
      .then((result) => setDepartments(result.data))
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load departments'))
  }, [canManageUsers, token])

  useEffect(() => {
    if (!userId || !token || !canManageUsers) return
    apiFetch<{ data: UserType }>(`/users/${userId}`, { token }).then(({ data }) => {
      setOriginalUser(data)
      setForm({ ...emptyForm, name: data.name, email: data.email, phone: mobileDigits(data.phone || ''), designation: data.designation || '', role: data.role, manager: data.manager || '', department: data.department || '', additionalDirectors: data.additionalDirectors || [], status: data.status, timezone: data.timezone || 'UTC' })
    }).catch((e) => setError(e instanceof Error ? e.message : 'Unable to load user'))
  }, [userId, token, canManageUsers])

  const createUser = async (event: FormEvent) => {
    event.preventDefault()
    setError('')

    if (!userId && form.role === 'admin' && adminAlreadyExists) {
      setError('An admin account already exists. Select another account type.')
      return
    }
    if (!form.name.trim() || !indianMobilePattern.test(form.phone)) {
      setError(!form.name.trim() ? 'Enter a valid name' : 'Enter a valid 10-digit Indian mobile number starting with 6–9')
      return
    }

    try {
      Intl.DateTimeFormat(undefined, { timeZone: form.timezone })
    } catch {
      setError('Select a valid timezone')
      return
    }

    setSaving(true)
    try {
      const payload: CreateUserPayload = {
        ...form,
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        phone: `+91${form.phone}`,
        manager: form.manager || undefined,
        department: form.department || undefined,
        reportingTo: undefined,
      }
      if (userId) {
        if (!originalUser) throw new Error('User details have not loaded')
        await updateUserInStore(userId, { name: payload.name, email: payload.email, phone: payload.phone, designation: payload.designation, ...(payload.role !== originalUser.role ? { role: payload.role } : {}), ...(payload.manager !== (originalUser.manager || undefined) ? { manager: payload.manager || null } : {}), additionalDirectors: payload.additionalDirectors, status: payload.status, timezone: payload.timezone, ...(payload.department !== (originalUser.department || undefined) ? { department: payload.department || null } : {}) })
        toast.success('User updated successfully')
        navigate('/users')
        return
      }
      const result = await createUserInStore(payload)
      setForm(emptyForm)
      if (result.meta.welcomeEmailQueued) toast.success('User created. Welcome email queued; delivery is not guaranteed.')
      else toast.warning('User created. Welcome email was not queued. Activate the account and configure email if needed, then send the welcome email from Users.', { autoClose: false })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : userId ? 'Unable to update user' : 'Unable to create user')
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
          </div>
          {error && <Alert variant="danger">{error}</Alert>}
          <Form onSubmit={createUser}>
            <Row className="g-3">
              <Col xs={12}>
                <h5 className="mb-0">Account and reporting</h5>
              </Col>
              <Col md={canSelectReportingUser ? 6 : 12}>
                <Form.Group controlId="create-user-role">
                  <Form.Label>Account type</Form.Label>
                  <Form.Select required value={form.role} disabled={rolesLoading || originalUser?.role === 'admin'} onChange={(event) => {
                    setForm({ ...form, role: event.target.value as UserType['role'], manager: '', department: ['admin', 'director'].includes(event.target.value) ? '' : form.department, additionalDirectors: [], reportingTo: [] })
                  }}>
                    <option value="">Select user type</option>
                    {originalUser && !roles.some((role) => role.name === originalUser.role) && <option value={originalUser.role}>{roleLabel(originalUser.role)} (existing)</option>}
                    {roles.filter((role) => role.name !== 'superadmin' && (role.name !== 'admin' || isSuperadmin || originalUser?.role === 'admin')).map((role) => <option key={role._id} value={role.name} disabled={!userId && role.name === 'admin' && adminAlreadyExists}>{role.label}{!userId && role.name === 'admin' && adminAlreadyExists ? ' (already exists)' : ''}</option>)}
                  </Form.Select>
                  {!userId && isSuperadmin && adminAlreadyExists && <Form.Text className="text-muted">One admin account already exists. You can create users with other account types.</Form.Text>}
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
              {isAdmin && form.role === 'director' && form.department && (
                <Col xs={12}><Alert variant="warning">This director has an existing department assignment. <Button type="button" size="sm" variant="outline-warning" onClick={() => setForm({ ...form, department: '' })}>Clear department</Button></Alert></Col>
              )}
              {canManageUsers && form.role && !['admin', 'director'].includes(form.role) && (
                <Col md={6}><Form.Group controlId="create-user-department"><Form.Label>Department (optional)</Form.Label><Form.Select value={form.department || ''} onChange={(event) => setForm({ ...form, department: event.target.value })}><option value="">No department assigned</option>{form.department && !departments.some((department) => department._id === form.department) && <option value={form.department}>Previously assigned department (inactive)</option>}{departments.map((department) => <option key={department._id} value={department._id}>{department.name} ({department.code})</option>)}</Form.Select></Form.Group></Col>
              )}
              <Col xs={12} className="pt-2">
                <hr className="my-2" />
                <h5 className="mb-0">User details</h5>
              </Col>
              <Col md={6}>
                <Form.Group controlId="create-user-name">
                  <Form.Label>Name</Form.Label>
                  <Form.Control required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group controlId="create-user-designation">
                  <Form.Label>Designation</Form.Label>
                  <Form.Control maxLength={120} value={form.designation} onChange={(event) => setForm({ ...form, designation: event.target.value })} placeholder="e.g. Finance Controller" />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group controlId="create-user-email">
                  <Form.Label>Email</Form.Label>
                  <Form.Control required type="email" maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
                </Form.Group>
              </Col>
              <Col md={6}>
                <Form.Group controlId="create-user-phone">
                  <Form.Label>Mobile Number</Form.Label>
                  <div className="input-group"><span className="input-group-text">+91</span><Form.Control required type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} value={form.phone} onChange={(event) => setForm({ ...form, phone: mobileDigits(event.target.value) })} placeholder="9876543210" title="Enter a 10-digit mobile number starting with 6–9" /></div>
                  <Form.Text className="text-muted">Enter 10 digits starting with 6–9.</Form.Text>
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
                  <Form.Control required maxLength={100} value={form.timezone} onChange={(event) => setForm({ ...form, timezone: event.target.value })} />
                </Form.Group>
              </Col>
              {form.role === 'manager' && canManageUsers && (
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
              <Button type="submit" disabled={loading || saving || rolesLoading || Boolean(userId && !originalUser)}>
                <IconifyIcon icon="bx:user-plus" className="me-1" />
                {saving ? 'Saving...' : pageTitle}
              </Button>
            </div>
          </Form>
        </CardBody>
      </Card>

    </>
  )
}

export default CreateUserPage
