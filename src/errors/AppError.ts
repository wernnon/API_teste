export abstract class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: unknown;
  public readonly isOperational = true;

  protected constructor(
    code: string,
    message: string,
    statusCode: number,
    details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    Error.captureStackTrace(this, new.target);
  }
}

export class BadRequestError extends AppError {
  constructor(
    message = 'Bad request',
    code = 'BAD_REQUEST',
    details?: unknown,
  ) {
    super(code, message, 400, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(
    message = 'Unauthorized',
    code = 'UNAUTHORIZED',
    details?: unknown,
  ) {
    super(code, message, 401, details);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = 'Forbidden',
    code = 'FORBIDDEN',
    details?: unknown,
  ) {
    super(code, message, 403, details);
  }
}

export class NotFoundError extends AppError {
  constructor(
    message = 'Resource not found',
    code = 'NOT_FOUND',
    details?: unknown,
  ) {
    super(code, message, 404, details);
  }
}

export class ConflictError extends AppError {
  constructor(
    message = 'Resource conflict',
    code = 'CONFLICT',
    details?: unknown,
  ) {
    super(code, message, 409, details);
  }
}

export class UnprocessableEntityError extends AppError {
  constructor(
    message = 'Unprocessable entity',
    code = 'UNPROCESSABLE_ENTITY',
    details?: unknown,
  ) {
    super(code, message, 422, details);
  }
}

export class BadGatewayError extends AppError {
  constructor(
    message = 'Bad gateway',
    code = 'BAD_GATEWAY',
    details?: unknown,
  ) {
    super(code, message, 502, details);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(
    message = 'Service unavailable',
    code = 'SERVICE_UNAVAILABLE',
    details?: unknown,
  ) {
    super(code, message, 503, details);
  }
}

export class InternalServerError extends AppError {
  constructor(
    message = 'Internal server error',
    code = 'INTERNAL_SERVER_ERROR',
    details?: unknown,
  ) {
    super(code, message, 500, details);
  }
}
