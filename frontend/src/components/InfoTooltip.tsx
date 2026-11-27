import { useId } from 'react'
import { OverlayTrigger, Tooltip } from 'react-bootstrap'

export default function InfoTooltip({ label, text }: { label: string; text: string }) {
  const id = useId()
  return <OverlayTrigger placement="top" trigger={['hover', 'focus', 'click']} overlay={<Tooltip id={id}>{text}</Tooltip>}>
    <button type="button" className="btn btn-link text-muted p-0 ms-2 align-baseline text-decoration-none" aria-label={`About ${label}`}>
      <span aria-hidden="true">ⓘ</span>
    </button>
  </OverlayTrigger>
}
