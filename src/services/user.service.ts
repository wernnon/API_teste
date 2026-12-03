import type { Usuario } from '@prisma/client';
import bcrypt from 'bcryptjs';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../errors/AppError.js';
import type { IUserRepository } from '../repositories/user.repository.js';
import type {
  CreateUserInput,
  ListUsersQuery,
  LoginInput,
  UserPublic,
} from '../schemas/user.schema.js';

const BCRYPT_SALT_ROUNDS = 10;

export interface PaginatedPublicUsers {
  data: UserPublic[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export class UserService {
  constructor(private readonly userRepository: IUserRepository) {}

  private toPublicUser(user: Usuario): UserPublic {
    return {
      id: user.id,
      nome: user.nome,
      email: user.email,
      role: user.role,
      ativo: user.ativo,
      criado_em: user.criado_em,
    };
  }

  async createUser(input: CreateUserInput): Promise<UserPublic> {
    const existing = await this.userRepository.findByEmail(input.email);
    if (existing) {
      throw new ConflictError(
        'E-mail already registered',
        'EMAIL_EXISTS',
      );
    }

    const senhaHash = await bcrypt.hash(input.senha, BCRYPT_SALT_ROUNDS);
    const created = await this.userRepository.create({
      nome: input.nome,
      email: input.email,
      senha_hash: senhaHash,
      role: input.role,
    });

    return this.toPublicUser(created);
  }

  async authenticateUser(input: LoginInput): Promise<UserPublic> {
    const user = await this.userRepository.findByEmail(input.email);
    if (!user || !user.ativo) {
      throw new UnauthorizedError(
        'Invalid email or password',
        'INVALID_CREDENTIALS',
      );
    }

    const isPasswordValid = await bcrypt.compare(input.senha, user.senha_hash);
    if (!isPasswordValid) {
      throw new UnauthorizedError(
        'Invalid email or password',
        'INVALID_CREDENTIALS',
      );
    }

    return this.toPublicUser(user);
  }

  async listUsers(query: ListUsersQuery): Promise<PaginatedPublicUsers> {
    const { data, total } = await this.userRepository.findAll({
      page: query.page,
      limit: query.limit,
      search: query.search,
    });

    return {
      data: data.map((user) => this.toPublicUser(user)),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async getUserById(id: number): Promise<UserPublic> {
    const user = await this.userRepository.findById(id);
    if (!user) {
      throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    }

    return this.toPublicUser(user);
  }
}
