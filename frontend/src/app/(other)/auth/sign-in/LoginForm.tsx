import PasswordFormInput from '@/components/form/PasswordFormInput'
import TextFormInput from '@/components/form/TextFormInput'
import { Button } from 'react-bootstrap'
import { Link } from 'react-router-dom'
import useSignIn from './useSignIn'

const LoginForm = () => {
  const { loading, login, control } = useSignIn()

  return (
    <form onSubmit={login} className="authentication-form">
      <TextFormInput control={control} name="identifier" containerClassName="mb-3" label="User ID" id="user-id" placeholder="Email or mobile number" />

      <PasswordFormInput
        control={control}
        name="password"
        containerClassName="mb-3"
        placeholder="Enter your password"
        id="password-id"
        label={
          <>
            <label className="form-label" htmlFor="example-password">
              Password
            </label>
          </>
        }
      />

      <div className="mb-3">
        <Link to="/auth/reset-pass" className="text-muted text-decoration-underline">
          Forgot password?
        </Link>
      </div>
      <div className="mb-1 text-center d-grid">
        <Button variant="primary" type="submit" disabled={loading}>
          Sign In
        </Button>
      </div>
    </form>
  )
}

export default LoginForm
