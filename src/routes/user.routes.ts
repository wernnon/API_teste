import { Role } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { UserController } from '../controllers/user.controller.js';
import { prisma } from '../prisma.js';
import { UserRepository } from '../repositories/user.repository.js';
import {
  createUserBodySchema,
  errorResponseSchema,
  listUsersQuerySchema,
  listUsersResponseSchema,
  loginBodySchema,
  loginResponseSchema,
  registerUserBodySchema,
  userPublicSchema,
} from '../schemas/user.schema.js';
import { UserService } from '../services/user.service.js';
import { authenticate, authorizeRoles } from '../utils/auth.middleware.js';

export interface UserRoutesOptions {
  userService?: UserService;
}

export async function userRoutes(
  app: FastifyInstance,
  options: UserRoutesOptions,
): Promise<void> {
  const userService =
    options.userService ?? new UserService(new UserRepository(prisma));
  const controller = new UserController(userService);
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.post(
    '/api/auth/register',
    {
      schema: {
        tags: ['Auth'],
        summary: 'Cadastro público de usuário padrão',
        description:
          'Cria um novo usuário com perfil USER para autenticação na API.',
        body: registerUserBodySchema,
        response: {
          201: userPublicSchema,
          400: errorResponseSchema,
          409: errorResponseSchema,
          500: errorResponseSchema,
        },
      },
    },
    controller.register,
  );

  typedApp.post(
    '/api/auth/login',
    {
      schema: {
        tags: ['Auth'],
        summary: 'Autentica usuário e gera token JWT',
        description: 'Valida e-mail e senha retornando um token JWT Bearer.',
        body: loginBodySchema,
        response: {
          200: loginResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          500: errorResponseSchema,
        },
      },
    },
    controller.login,
  );

  typedApp.post(
    '/api/users',
    {
      preHandler: [authenticate, authorizeRoles(Role.ADMIN)],
      schema: {
        tags: ['Users'],
        summary: 'Criação administrativa de usuário',
        description:
          'Cria um novo usuário (ADMIN ou USER). Requer token JWT de administrador.',
        security: [{ bearerAuth: [] }],
        body: createUserBodySchema,
        response: {
          201: userPublicSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          409: errorResponseSchema,
          500: errorResponseSchema,
        },
      },
    },
    controller.create,
  );

  typedApp.get(
    '/api/users',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['Users'],
        summary: 'Lista usuários cadastrados',
        description:
          'Retorna listagem paginada de usuários com suporte a busca textual por nome ou e-mail.',
        security: [{ bearerAuth: [] }],
        querystring: listUsersQuerySchema,
        response: {
          200: listUsersResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          500: errorResponseSchema,
        },
      },
    },
    controller.list,
  );
}
