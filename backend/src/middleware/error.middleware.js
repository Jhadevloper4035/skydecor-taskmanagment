export function notFound(req, res) {
  res.status(404).json({ error: { message: 'Route not found' } });
}

export function errorHandler(err, req, res, next) {
  if (err.name === 'VersionError') {
    return res.status(409).json({ error: { message: 'This record changed. Refresh and try again.' } });
  }
  if (err.code === 11000 && (err.keyPattern?.phone || err.keyPattern?.email)) {
    return res.status(409).json({ error: { message: 'Email or mobile number is already in use' } });
  }
  if (err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: { message: 'Each file must be 25 MB or smaller.' } });
    return res.status(400).json({ error: { message: err.message } });
  }

  if (err.name === 'ValidationError') {
    return res.status(400).json({ error: { message: err.message } });
  }

  if (err.name === 'CastError') {
    return res.status(400).json({ error: { message: 'Invalid id' } });
  }

  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: { message: err.message } });
  }

  console.error(err);
  return res.status(500).json({ error: { message: 'Internal server error' } });
}
