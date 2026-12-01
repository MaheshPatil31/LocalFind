import multer from 'multer';

const storage = multer.memoryStorage();

const fileFilter = (request, file, callback) => {
  const allowedTypes = [
    'image/jpeg',
    'image/png',
    'image/webp',
  ];

  if (allowedTypes.includes(file.mimetype)) {
    callback(null, true);
  } else {
    const error = new Error('Only JPG, PNG, and WebP images are allowed.');
    error.statusCode = 400;
    callback(error, false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});

export default upload;