import { Role } from '@prisma/client';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  CreateUserInput,
  ListUsersQuery,
  LoginInput,
  RegisterUserInput,
} from '../schemas/user.schema.js';
import type { UserService } from '../services/user.service.js';

export class UserController {
  constructor(private readonly userService: UserService) {}

  create = async (
    request: FastifyRequest<{ Body: CreateUserInput }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const user = await this.userService.createUser(request.body);
    await reply.status(201).send(user);
  };

  register = async (
    request: FastifyRequest<{ Body: RegisterUserInput }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const user = await this.userService.createUser({
      ...request.body,
      role: Role.USER,
    });
    await reply.status(201).send(user);
  };

  login = async (
    request: FastifyRequest<{ Body: LoginInput }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const user = await this.userService.authenticateUser(request.body);
    const token = await reply.jwtSign({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    await reply.status(200).send({
      token,
      user,
    });
  };

  list = async (
    request: FastifyRequest<{ Querystring: ListUsersQuery }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const result = await this.userService.listUsers(request.query);
    await reply.status(200).send(result);
  };
}
