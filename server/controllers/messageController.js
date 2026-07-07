const { Readable } = require('stream');
const asyncHandler = require('../utils/asyncHandler');
const { cloudinary, hasCloudinaryConfig } = require('../config/cloudinary');

function uploadBuffer(file) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'chatsphere',
        resource_type: 'auto',
        public_id: `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`
      },
      (error, result) => (error ? reject(error) : resolve(result))
    );
    Readable.from(file.buffer).pipe(stream);
  });
}

exports.upload = asyncHandler(async (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'File is required' });
  if (!hasCloudinaryConfig()) {
    return res.status(503).json({ message: 'Cloudinary credentials are not configured' });
  }

  const result = await uploadBuffer(req.file);
  res.status(201).json({
    fileUrl: result.secure_url,
    fileType: req.file.mimetype,
    fileName: req.file.originalname
  });
});
