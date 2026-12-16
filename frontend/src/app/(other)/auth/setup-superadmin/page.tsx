import LogoBox from '@/components/LogoBox'
import PageMetaData from '@/components/PageTitle'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import { useAuthStore } from '@/store/authStore'
import { buildApiUrl } from '@/helpers/apiUrl'
import { indianMobilePattern, mobileDigits } from '@/helpers/phone'
import { yupResolver } from '@hookform/resolvers/yup'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Alert, Button, Card, CardBody, Col, Form, Row, Spinner } from 'react-bootstrap'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'react-toastify'
import * as yup from 'yup'
import signInImg from '@/assets/images/sign-in.svg'

const setupSchema = yup.object({
  name: yup.string().trim().max(120, 'Use at most 120 characters').required('Enter your name'),
  email: yup.string().trim().email('Enter a valid email address').max(254).required('Enter your email address'),
  phone: yup.string().required('Enter your mobile number').matches(indianMobilePattern, 'Enter a valid 10-digit mobile number starting with 6–9'),
  password: yup.string().min(8, 'Use at least 8 characters').max(128, 'Use at most 128 characters').required('Create a password'),
  setupSecret: yup.string().max(1024).required('Enter the setup secret'),
})

const SetupAdmin = () => {
  const setupAdmin = useAuthStore((state) => state.setupAdmin)
  const loading = useAuthStore((state) => state.loading)
  const navigate = useNavigate()
  const [checking, setChecking] = useState(true)
  const [checkError, setCheckError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [showPassword, setShowPassword] = useState(false)
  const [showSecret, setShowSecret] = useState(false)
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: yupResolver(setupSchema),
    defaultValues: { name: '', email: '', phone: '', password: '', setupSecret: '' },
  })

  useEffect(() => {
    const controller = new AbortController()
    setChecking(true)
    setCheckError('')
    fetch(buildApiUrl('/auth/setup/status'), { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('We could not check setup availability. Please try again.')
        const result = await response.json()
        if (!result.available) navigate('/auth/sign-in', { replace: true })
        else setChecking(false)
      })
      .catch(() => {
        if (!controller.signal.aborted) setCheckError('We could not check setup availability. Please try again.')
      })
    return () => controller.abort()
  }, [attempt, navigate])

  const createAdmin = handleSubmit(async (values) => {
    try {
      await setupAdmin({ ...values, phone: `+91${values.phone}` })
      navigate('/users')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to create the account. Please try again.')
    }
  })

  return <>
    <PageMetaData title="Set up administrator" />
    <Card className="auth-card setup-admin-card">
      <CardBody className="p-0">
        <Row className="g-0 setup-admin-layout">
          <Col lg={6} className="d-none d-lg-block border-end">
            <div className="auth-page-sidebar">
              <img src={signInImg} width={521} height={521} alt="" className="img-fluid" />
            </div>
          </Col>
          <Col lg={6} className="auth-form-panel">
            <div className="setup-admin-content p-4">
              <LogoBox containerClassName="mx-auto mb-4 text-center auth-logo" />
              <h1 className="fw-bold text-center fs-18">Create admin account</h1>
              <p className="text-muted text-center mt-1 mb-4">Create an administrator when no admin account exists.</p>

              <Row className="justify-content-center"><Col xs={12} md={8}>

        {checkError ? <Alert variant="danger" role="alert"><p className="mb-2">{checkError}</p><Button variant="outline-danger" size="sm" onClick={() => setAttempt((value) => value + 1)}>Try again</Button></Alert>
          : checking ? <div className="setup-admin-check" role="status"><Spinner size="sm" animation="border" /> Checking setup availability…</div>
          : <Form onSubmit={createAdmin} noValidate>
            <div className="setup-admin-fields">
              <Form.Group controlId="setup-name"><Form.Label>Full name</Form.Label><Form.Control {...register('name')} autoComplete="name" placeholder="Enter your full name" isInvalid={!!errors.name} /><Form.Control.Feedback type="invalid">{errors.name?.message}</Form.Control.Feedback></Form.Group>
              <Form.Group controlId="setup-phone"><Form.Label>Mobile number</Form.Label><div className="input-group"><span className="input-group-text">+91</span><Form.Control {...register('phone')} type="tel" inputMode="numeric" maxLength={10} autoComplete="tel-national" onInput={(event) => { event.currentTarget.value = mobileDigits(event.currentTarget.value) }} placeholder="9876543210" isInvalid={!!errors.phone} /><Form.Control.Feedback type="invalid">{errors.phone?.message}</Form.Control.Feedback></div><Form.Text>Enter 10 digits starting with 6–9.</Form.Text></Form.Group>
              <Form.Group controlId="setup-email" className="setup-admin-full"><Form.Label>Email address</Form.Label><Form.Control {...register('email')} type="email" autoComplete="email" placeholder="you@company.com" isInvalid={!!errors.email} /><Form.Control.Feedback type="invalid">{errors.email?.message}</Form.Control.Feedback></Form.Group>
              <Form.Group controlId="setup-password" className="setup-admin-full"><Form.Label>Password</Form.Label><div className="setup-admin-password"><Form.Control {...register('password')} type={showPassword ? 'text' : 'password'} autoComplete="new-password" placeholder="Create a password" isInvalid={!!errors.password} aria-describedby="setup-password-help" /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}><IconifyIcon icon={showPassword ? 'bi:eye-slash' : 'bi:eye'} /></button><Form.Control.Feedback type="invalid">{errors.password?.message}</Form.Control.Feedback></div><Form.Text id="setup-password-help">Use at least 8 characters. Choose a password you don’t use elsewhere.</Form.Text></Form.Group>
            </div>
            <Form.Group controlId="setup-secret" className="mt-3"><Form.Label>Setup secret</Form.Label><div className="setup-admin-password"><Form.Control {...register('setupSecret')} type={showSecret ? 'text' : 'password'} autoComplete="off" placeholder="Enter your setup secret" isInvalid={!!errors.setupSecret} aria-describedby="setup-secret-help" /><button type="button" aria-label={showSecret ? 'Hide setup secret' : 'Show setup secret'} aria-pressed={showSecret} onClick={() => setShowSecret(!showSecret)}><IconifyIcon icon={showSecret ? 'bi:eye-slash' : 'bi:eye'} /></button><Form.Control.Feedback type="invalid">{errors.setupSecret?.message}</Form.Control.Feedback></div>
              <Form.Text id="setup-secret-help" className="text-muted">Use the SETUP_SECRET configured for this server. Keep it private.</Form.Text>
            </Form.Group>
            <Button className="setup-admin-submit" variant="primary" type="submit" disabled={loading}>{loading ? 'Creating account…' : 'Create admin account'} <IconifyIcon icon="bi:arrow-right" /></Button>
          </Form>}
              <div className="text-center mt-3"><Link to="/auth/sign-in">Back to sign in</Link></div>
              </Col></Row>
            </div>
          </Col>
        </Row>
      </CardBody>
    </Card>
  </>
}

export default SetupAdmin
