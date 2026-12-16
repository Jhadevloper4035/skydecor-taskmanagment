import { useState, type ChangeEvent } from 'react'
import { toast } from 'react-toastify'
import { Alert, Button, Card, CardBody, Form, Table } from 'react-bootstrap'
import PageMetaData from '@/components/PageTitle'
import { apiFetch } from '@/helpers/api'
import { useAuthContext } from '@/context/useAuthContext'

const headers = ['name', 'email', 'phone', 'role', 'managerEmail', 'designation', 'timezone'] as const
type Row = Record<(typeof headers)[number], string>
type Result = { row: number; status: string; message: string }

function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], field = '', quoted = false, closed = false
  const input = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < input.length; i++) {
    const char = input[i]
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { field += '"'; i++ }
      else if (char === '"') { quoted = false; closed = true }
      else field += char
    } else if (char === '"' && !field && !closed) quoted = true
    else if (char === ',') { row.push(field); field = ''; closed = false }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''; closed = false
    } else {
      if (closed || char === '"') throw new Error('Invalid CSV quoting')
      field += char
    }
  }
  if (quoted) throw new Error('A quoted field is not closed')
  if (field || row.length || closed) { row.push(field); rows.push(row) }
  return rows
}

const BulkUsers = () => {
  const { user } = useAuthContext()
  const [rows, setRows] = useState<Row[]>([])
  const [results, setResults] = useState<Result[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmed, setConfirmed] = useState(false)

  const loadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    setRows([]); setResults([]); setError(''); setMessage('')
    const file = event.target.files?.[0]
    if (!file) return
    try {
      if (!file.name.toLowerCase().endsWith('.csv') || file.size > 256 * 1024) throw new Error('Choose a CSV file no larger than 256 KB')
      const parsed = parseCsv(await file.text())
      const columns = parsed.shift()?.map((value) => value.trim())
      if (!columns || columns.length !== headers.length || headers.some((value, index) => value !== columns[index])) throw new Error('The CSV headers must match the sample exactly')
      if (!parsed.length || parsed.length > 100) throw new Error('The file must contain 1 to 100 rows')
      if (parsed.some((values) => values.length !== headers.length || values.every((value) => !value.trim()))) throw new Error('Every row must have all seven columns; remove blank rows')
      setRows(parsed.map((values) => Object.fromEntries(headers.map((key, index) => [key, values[index].trim()])) as Row))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to read file') }
  }

  const importUsers = async () => {
    setBusy(true); setError(''); setMessage(''); setResults([])
    try {
      const response = await apiFetch<{ data: Result[] }>('/users/bulk', { method: 'POST', body: JSON.stringify({ users: rows }) })
      setResults(response.data); setRows([])
      setMessage('Import finished. Review each row below. Upload a corrected file to retry failed rows.')
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'Import failed. Check existing users before retrying.') }
    finally { setBusy(false) }
  }

  const sendEmails = async () => {
    setBusy(true); setError(''); setMessage('')
    try {
      const response = await apiFetch<{ data: { queued: number; failed: number } }>('/users/account-emails', { method: 'POST' })
      setMessage(`${response.data.queued} emails queued; ${response.data.failed} could not be queued. Queued does not mean delivered.`)
      setConfirmed(false)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to queue emails') }
    finally { setBusy(false) }
  }

  if (!['admin', 'superadmin'].includes(user?.role || '')) return <Alert variant="warning">Only administrators can manage bulk users.</Alert>
  return <>
    <PageMetaData title="Bulk Users" />
    <Card><CardBody>
      <h4>Bulk create users</h4>
      <p>Download the sample, edit it in Excel, and save it as CSV UTF-8. Upload up to 100 users per file.</p>
      <ul>
        <li>Keep the seven column headings and their order. Name, email, phone and role are required.</li>
        <li>Role must be an existing account type; admin accounts cannot be imported. Duplicate emails are rejected, never updated.</li>
        <li>Use the reporting person’s email in managerEmail: managers report to directors, team leads to managers, and team members to team leads. Directors leave this field empty.</li>
        <li>Users are created in hierarchy order: directors, managers, team leads, then team members. Reporting people can be in the same file or already active in the system.</li>
        <li>Designation and timezone are optional; timezone defaults to UTC and must be an IANA timezone such as Asia/Kolkata. Format phone numbers as text in Excel.</li>
        <li>Accounts are active. No passwords are included in the file. Send account emails below so users can set their own password.</li>
      </ul>
      <a download="bulk-users-sample.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent('name,email,phone,role,managerEmail,designation,timezone\nExample Director,director@example.com,+919876543210,director,,,Asia/Kolkata\nExample Manager,manager@example.com,+919876543211,manager,director@example.com,,Asia/Kolkata\nExample Lead,lead@example.com,+919876543212,team-lead,manager@example.com,,Asia/Kolkata\nExample Member,member@example.com,+919876543213,sales,lead@example.com,,Asia/Kolkata\n')}>Download sample for Excel (CSV)</a>
      <Form.Group className="my-3"><Form.Label>CSV file</Form.Label><Form.Control type="file" accept=".csv,text/csv" onChange={loadFile} disabled={busy} /></Form.Group>
      {error && <Alert variant="danger" role="alert">{error}</Alert>}
      {message && <Alert variant="info" role="status">{message}</Alert>}
      {rows.length > 0 && <><p>{rows.length} rows ready to import. Check names and emails before creating accounts.</p><div className="table-responsive"><Table size="sm" striped><thead><tr><th>Row</th><th>Name</th><th>Email</th><th>Role</th><th>Reporting email</th></tr></thead><tbody>{rows.map((row, index) => <tr key={index}><td>{index + 2}</td><td>{row.name}</td><td>{row.email}</td><td>{row.role}</td><td>{row.managerEmail || '—'}</td></tr>)}</tbody></Table></div><Button disabled={busy} onClick={importUsers}>Create {rows.length} users</Button></>}
      {results.length > 0 && <div className="table-responsive mt-3"><Table size="sm"><thead><tr><th>Row</th><th>Result</th><th>Details</th></tr></thead><tbody>{results.map((result) => <tr key={result.row}><td>{result.row}</td><td>{result.status}</td><td>{result.message}</td></tr>)}</tbody></Table></div>}
      <hr className="my-4" />
      <h4>Send account emails</h4>
      <p>Queue an email to every active user, including existing users. Each email includes account details and a link to set or change their password. Existing passwords are not sent or changed.</p>
      <Form.Check id="confirm-emails" type="checkbox" label="I want to email all active users" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mb-3" />
      <Button variant="outline-primary" disabled={!confirmed || busy} onClick={sendEmails}>Queue account emails</Button>
    </CardBody></Card>
  </>
}
export default BulkUsers
