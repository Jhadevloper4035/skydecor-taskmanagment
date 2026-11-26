import { type FormEvent, useState } from 'react'
import { Alert, Button, Form } from 'react-bootstrap'
import { useSearchParams } from 'react-router-dom'

import { apiFetch } from '@/helpers/api'
import { useNotificationContext } from '@/context/useNotificationContext'
import { useAuthStore } from '@/store/authStore'

const ResetPassForm = () => {
  const [searchParams] = useSearchParams()
  const [email, setEmail] = useState(() => searchParams.get('email') || '')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const [complete, setComplete] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const { showNotification } = useNotificationContext()

  const requestCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      await apiFetch('/auth/password-reset/request', { method: 'POST', body: JSON.stringify({ email }) })
      setCodeSent(true)
      showNotification({ message: 'If an active account uses this email, a verification code has been sent. Check your inbox and spam folder.', variant: 'info', delay: 6000 })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unable to send the reset code'
      setError(message)
      showNotification({ message, variant: 'danger', delay: 6000 })
    } finally {
      setLoading(false)
    }
  }

  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (password !== confirmPassword) {
      setError('Passwords do not match')
      showNotification({ message: 'Passwords do not match', variant: 'danger', delay: 6000 })
      return
    }
    setLoading(true)
    setError('')
    try {
      await apiFetch('/auth/password-reset/confirm', { method: 'POST', body: JSON.stringify({ email, code, password }) })
      useAuthStore.getState().clearSession()
      setComplete(true)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unable to change password'
      setError(message)
      showNotification({ message, variant: 'danger', delay: 6000 })
    } finally {
      setLoading(false)
    }
  }

  if (complete) return <Alert variant="success" className="mb-0">Password changed. You can now sign in with your new password.</Alert>

  return (
    <>
      {error && <Alert variant="danger">{error}</Alert>}
      {!codeSent ? (
        <form className="authentication-form" onSubmit={requestCode}>
          <Form.Group className="mb-3" controlId="email-id">
            <Form.Label>Email</Form.Label>
            <Form.Control required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Enter your email" autoComplete="email" />
          </Form.Group>
          <div className="mb-1 text-center d-grid">
            <Button variant="primary" type="submit" disabled={loading}>{loading ? 'Sending…' : 'Send verification code'}</Button>
          </div>
        </form>
      ) : (
        <form className="authentication-form" onSubmit={changePassword}>
          <Alert variant="info">If an active account uses {email}, a six-digit code has been sent. Check your inbox and spam folder. If you don’t receive one, check the email address or contact your administrator.</Alert>
          <Form.Group className="mb-3" controlId="reset-code">
            <Form.Label>Verification code</Form.Label>
            <Form.Control required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} autoComplete="one-time-code" />
          </Form.Group>
          <Form.Group className="mb-3" controlId="new-password">
            <Form.Label>New password</Form.Label>
            <Form.Control required type="password" minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" />
          </Form.Group>
          <Form.Group className="mb-3" controlId="confirm-password">
            <Form.Label>Confirm new password</Form.Label>
            <Form.Control required type="password" minLength={8} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" />
          </Form.Group>
          <div className="d-grid gap-2">
            <Button variant="primary" type="submit" disabled={loading}>{loading ? 'Changing…' : 'Change password'}</Button>
            <Button variant="link" type="button" disabled={loading} onClick={() => { setCodeSent(false); setError('') }}>Send a new code</Button>
          </div>
        </form>
      )}
    </>
  )
}

export default ResetPassForm
