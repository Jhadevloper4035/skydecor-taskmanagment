import { Button, FormLabel, FormText } from 'react-bootstrap'

import Dropzone from 'react-dropzone'
import { toast } from 'react-toastify'

import useFileUploader from '@/hooks/useFileUploader'
import type { DropzoneFormInputProps } from '@/types/component-props'
import IconifyIcon from '../wrappers/IconifyIcon'

function fileName(file: File & { path?: string }) {
  return (file.path || file.name).replace(/^\.?\//, '')
}

function fileExtension(file: File & { path?: string }) {
  return fileName(file).split('.').pop()?.toUpperCase() || 'FILE'
}

function fileIcon(file: File & { path?: string; type?: string }) {
  if (file.type?.startsWith('image/')) return 'bx:image'
  const extension = fileExtension(file).toLowerCase()
  if (extension === 'pdf') return 'bx:file'
  if (['xls', 'xlsx', 'csv'].includes(extension)) return 'bx:spreadsheet'
  if (['doc', 'docx', 'txt'].includes(extension)) return 'bx:file-blank'
  return 'bx:paperclip'
}

const DropzoneFormInput = ({
  label,
  labelClassName,
  helpText,
  iconProps,
  showPreview,
  text,
  textClassName,
  onFileUpload,
}: DropzoneFormInputProps) => {
  const { selectedFiles, handleAcceptedFiles, removeFile } = useFileUploader(showPreview)
  return (
    <>
      {label && <FormLabel className={labelClassName}>{label}</FormLabel>}

      <Dropzone
        onDrop={(acceptedFiles, rejectedFiles) => {
          if (rejectedFiles.length && onFileUpload) {
            toast.error(rejectedFiles.some(({ errors }) => errors.some(({ code }) => code === 'file-too-large'))
              ? 'Each file must be 25 MB or smaller.'
              : 'Select up to 5 files at a time.')
          }
          if (acceptedFiles.length) handleAcceptedFiles(acceptedFiles, onFileUpload)
        }}
        maxFiles={5}
        maxSize={onFileUpload ? 25 * 1024 * 1024 : undefined}
      >
        {({ getRootProps, getInputProps }) => (
          <div className="dropzone dropzone-custom">
            <div className="dz-message" {...getRootProps()}>
              <input {...getInputProps()} />
              <div className="dz-upload-icon">
                <IconifyIcon icon={iconProps?.icon ?? 'bx:cloud-upload'} {...iconProps} />
              </div>
              <div>
                <h5 className={textClassName}>{text}</h5>
                {helpText && typeof helpText === 'string' ? <FormText>{helpText}</FormText> : helpText}
              </div>
            </div>
            {showPreview && selectedFiles.length > 0 && (
              <div className="dz-preview-list">
                {(selectedFiles || []).map((file) => (
                  <div className="dz-file-row" key={file.path || file.name}>
                    <div className="dz-file-thumb">
                      {file.preview ? (
                        <img alt={fileName(file)} src={file.preview} />
                      ) : (
                        <IconifyIcon icon={fileIcon(file)} />
                      )}
                    </div>
                    <div className="dz-file-meta">
                      <div className="dz-file-name" title={fileName(file)}>{fileName(file)}</div>
                      <div className="dz-file-detail">{fileExtension(file)} · {file.formattedSize}</div>
                    </div>
                    {removeFile && (
                      <Button variant="link" className="dz-file-remove" onClick={() => removeFile(file)} aria-label={`Remove ${fileName(file)}`}>
                        <IconifyIcon icon="bx:x" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Dropzone>
    </>
  )
}

export default DropzoneFormInput
