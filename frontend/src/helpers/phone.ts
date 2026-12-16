export const indianMobilePattern = /^[6-9]\d{9}$/

export function mobileDigits(value: string) {
  const trimmed = value.trim()
  const withoutPrefix = trimmed.startsWith('+91') ? trimmed.slice(3) : trimmed
  return withoutPrefix.replace(/\D/g, '').slice(0, 10)
}
