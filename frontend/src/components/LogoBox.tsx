import { Link } from 'react-router-dom'

import type { LogoBoxProps } from '@/types/component-props'

import logoDark from '@/assets/images/logo-dark.png'
import logoLight from '@/assets/images/logo-light.png'
import logoSm from '@/assets/images/logo-sm.png'

function logoClass(base: string, extra?: string) {
  return [base, extra].filter(Boolean).join(' ')
}

const LogoBox = ({ containerClassName, squareLogo, textLogo }: LogoBoxProps) => {
  return (
    <div className={containerClassName ?? ''}>
      <Link to="/" className="logo-dark">
        <img src={logoSm} className={logoClass('logo-sm', squareLogo?.className)} alt="Skydecor monogram" />
        <img src={logoDark} className={logoClass('logo-lg', textLogo?.className)} alt="Skydecor" />
      </Link>
      <Link to="/" className="logo-light">
        <img src={logoSm} className={logoClass('logo-sm', squareLogo?.className)} alt="Skydecor monogram" />
        <img src={logoLight} className={logoClass('logo-lg', textLogo?.className)} alt="Skydecor" />
      </Link>
    </div>
  )
}

export default LogoBox
