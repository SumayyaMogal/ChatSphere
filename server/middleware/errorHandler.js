module.exports = function errorHandler(err, _req, res, _next) {
  if (err.name === 'MulterError') {
    return res.status(400).json({ message: err.code === 'LIMIT_FILE_SIZE' ? 'File is too large' : err.message });
  }

  if (err.message === 'Unsupported file type') {
    return res.status(400).json({ message: err.message });
  }

  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({ message: `${field} already exists` });
  }

  console.error(err);
  res.status(err.status || 500).json({ message: err.publicMessage || 'Something went wrong' });
};
