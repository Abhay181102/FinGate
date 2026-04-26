// 404 fallback
const notFound = (req, res, next) => {
  res.status(404);
  const error = new Error(`Not Found - ${req.originalUrl}`);
  next(error);
};

// catch-all error handler
const errorHandler = (err, req, res, next) => {
  let statusCode = res.statusCode === 200 ? 500 : res.statusCode;

  // mongoose validation
  if (err.name === 'ValidationError') {
    statusCode = 400;
  }

  // duplicate key from a unique index
  if (err.code === 11000) {
    statusCode = 409;
    err.message = 'Duplicate field value entered';
  }

  // bad ObjectId in the url
  if (err.name === 'CastError') {
    statusCode = 400;
    err.message = 'Invalid ID format';
  }

  // ml service errors carry their own status
  if (err.statusCode) {
    statusCode = err.statusCode;
  }

  res.status(statusCode).json({
    message: err.message,
    stack: process.env.NODE_ENV === 'development' ? err.stack : undefined,
  });
};

module.exports = { notFound, errorHandler };
