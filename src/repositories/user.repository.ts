import type { PrismaClient, Role, Usuario } from '@prisma/client';

export interface CreateUserData {
  nome: string;
  email: string;
  senha_hash: string;
  role?: Role;
}

export interface FindAllUsersParams {
  page: number;
  limit: number;
  search?: string;
}

export interface PaginatedUsersResult {
  data: Usuario[];
  total: number;
}

export interface IUserRepository {
  create(data: CreateUserData): Promise<Usuario>;
  findByEmail(email: string): Promise<Usuario | null>;
  findById(id: number): Promise<Usuario | null>;
  findAll(params: FindAllUsersParams): Promise<PaginatedUsersResult>;
}

export class UserRepository implements IUserRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateUserData): Promise<Usuario> {
    return this.db.usuario.create({
      data: {
        nome: data.nome,
        email: data.email,
        senha_hash: data.senha_hash,
        role: data.role,
      },
    });
  }

  async findByEmail(email: string): Promise<Usuario | null> {
    return this.db.usuario.findUnique({
      where: { email },
    });
  }

  async findById(id: number): Promise<Usuario | null> {
    return this.db.usuario.findUnique({
      where: { id },
    });
  }

  async findAll(params: FindAllUsersParams): Promise<PaginatedUsersResult> {
    const { page, limit, search } = params;
    const skip = (page - 1) * limit;

    const where = search
      ? {
          OR: [
            { nome: { contains: search, mode: 'insensitive' as const } },
            { email: { contains: search, mode: 'insensitive' as const } },
          ],
        }
      : undefined;

    const [data, total] = await Promise.all([
      this.db.usuario.findMany({
        where,
        skip,
        take: limit,
        orderBy: { criado_em: 'desc' },
      }),
      this.db.usuario.count({ where }),
    ]);

    return { data, total };
  }
}
