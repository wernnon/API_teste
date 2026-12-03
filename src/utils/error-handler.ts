import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
} from 'fastify-type-provider-zod';
import { ZodError } from 'zod';
import { AppError } from '../errors/AppError.js';

interface ValidationFieldDetail {
  field: string;
  message: string;
}

interface ErrorResponseBody {
  status: 'error';
  code: string;
  message: string;
  details?: unknown;
}

function formatErrorBody(
  code: string,
  message: string,
  details?: unknown,
): ErrorResponseBody {
  return details !== undefined
    ? { status: 'error', code, message, details }
    : { status: 'error', code, message };
}

function isFastifyError(error: unknown): error is FastifyError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code: unknown }).code === 'string'
  );
}

export function errorHandler(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  if (error instanceof AppError) {
    return reply
      .status(error.statusCode)
      .send(formatErrorBody(error.code, error.message, error.details));
  }

  if (hasZodFastifySchemaValidationErrors(error)) {
    const details: ValidationFieldDetail[] = error.validation.map((issue) => ({
      field: issue.instancePath ? issue.instancePath.replace(/^\//, '').replace(/\//g, '.') : 'request',
      message: issue.message ?? 'Invalid value',
    }));

    return reply
      .status(400)
      .send(formatErrorBody('VALIDATION_ERROR', 'Validation failed', details));
  }

  if (error instanceof ZodError) {
    const details: ValidationFieldDetail[] = error.issues.map((issue) => ({
      field: issue.path.length > 0 ? issue.path.join('.') : 'request',
      message: issue.message,
    }));

    return reply
      .status(400)
      .send(formatErrorBody('VALIDATION_ERROR', 'Validation failed', details));
  }

  if (isResponseSerializationError(error)) {
    request.log.error({ err: error }, 'Response serialization error');
    return reply
      .status(500)
      .send(
        formatErrorBody(
          'INTERNAL_SERVER_ERROR',
          'Response serialization failed',
        ),
      );
  }

  if (isFastifyError(error)) {
    if (
      error.code === 'FST_ERR_VALIDATION' ||
      error.code === 'FST_ERR_CTP_INVALID_JSON_BODY' ||
      error.code === 'FST_ERR_CTP_EMPTY_JSON_BODY' ||
      error.statusCode === 400
    ) {
      return reply
        .status(400)
        .send(
          formatErrorBody(
            'VALIDATION_ERROR',
            error.message || 'Invalid request payload',
          ),
        );
    }

    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      return reply
        .status(error.statusCode)
        .send(formatErrorBody(error.code, error.message));
    }
  }

  request.log.error({ err: error }, 'Unhandled server error');

  return reply
    .status(500)
    .send(formatErrorBody('INTERNAL_SERVER_ERROR', 'Internal server error'));
}

export function notFoundHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  return reply
    .status(404)
    .send(
      formatErrorBody(
        'NOT_FOUND',
        `Route ${request.method} ${request.url} not found`,
      ),
    );
}
