import type { Role } from '@prisma/client';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ForbiddenError, UnauthorizedError } from '../errors/AppError.js';

export interface JwtUserPayload {
  sub: number;
  email: string;
  role: Role;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtUserPayload;
    user: JwtUserPayload;
  }
}

export async function authenticate(
  request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {
  try {
    await request.jwtVerify();
  } catch {
    throw new UnauthorizedError(
      'Invalid or missing authentication token',
      'UNAUTHORIZED',
    );
  }
}

export function authorizeRoles(...allowedRoles: Role[]) {
  return async (
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> => {
    if (!request.user) {
      throw new UnauthorizedError(
        'Authentication required',
        'UNAUTHORIZED',
      );
    }

    if (!allowedRoles.includes(request.user.role)) {
      throw new ForbiddenError(
        'Insufficient permissions for this resource',
        'FORBIDDEN',
      );
    }
  };
}
