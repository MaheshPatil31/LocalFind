const MULTER_MESSAGES = {
  LIMIT_FILE_SIZE: 'Each image must be 5 MB or smaller.',
  LIMIT_UNEXPECTED_FILE: 'You can upload up to 6 images at a time.',
};

export function errorHandler(error, _request, response, _next) {
  let statusCode = error.statusCode || 500;
  let message = error.message;

  if (error.name === 'ValidationError' || error.name === 'CastError') statusCode = 400;

  // Upload problems (too many/large files) are client errors, not server errors.
  if (error.name === 'MulterError') {
    statusCode = 400;
    message = MULTER_MESSAGES[error.code] || error.message;
  }

  response.status(statusCode).json({
    message: statusCode === 500 ? 'Internal server error' : message,
  });
}
