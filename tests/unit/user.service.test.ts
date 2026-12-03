import type { Role, Usuario } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { describe, expect, it, vi } from 'vitest';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../../src/errors/AppError.js';
import type { IUserRepository } from '../../src/repositories/user.repository.js';
import { UserService } from '../../src/services/user.service.js';

function makeUser(overrides: Partial<Usuario> = {}): Usuario {
  return {
    id: 1,
    nome: 'Usuário Teste',
    email: 'user@example.com',
    senha_hash: bcrypt.hashSync('secret123', 4),
    role: 'USER' as Role,
    ativo: true,
    criado_em: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function createMockUserRepo(): IUserRepository {
  return {
    create: vi.fn(),
    findByEmail: vi.fn(),
    findById: vi.fn(),
    findAll: vi.fn(),
  };
}

describe('UserService', () => {
  it('should hash password and create a user without exposing senha_hash', async () => {
    const repo = createMockUserRepo();
    vi.mocked(repo.findByEmail).mockResolvedValue(null);
    vi.mocked(repo.create).mockImplementation(async (data) =>
      makeUser({
        id: 10,
        nome: data.nome,
        email: data.email,
        senha_hash: data.senha_hash,
        role: data.role ?? 'USER',
      }),
    );

    const service = new UserService(repo);
    const created = await service.createUser({
      nome: 'Ana Silva',
      email: 'ana@example.com',
      senha: 'password123',
      role: 'USER',
    });

    expect(repo.create).toHaveBeenCalledTimes(1);
    const createCall = vi.mocked(repo.create).mock.calls[0]?.[0];
    expect(createCall?.senha_hash).not.toBe('password123');
    expect(await bcrypt.compare('password123', createCall?.senha_hash ?? '')).toBe(true);
    expect(created).not.toHaveProperty('senha_hash');
    expect(created.email).toBe('ana@example.com');
  });

  it('should throw ConflictError (EMAIL_EXISTS) when email already exists', async () => {
    const repo = createMockUserRepo();
    vi.mocked(repo.findByEmail).mockResolvedValue(makeUser());

    const service = new UserService(repo);

    await expect(
      service.createUser({
        nome: 'Outro',
        email: 'user@example.com',
        senha: 'password123',
        role: 'USER',
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'EMAIL_EXISTS',
    });
    expect(ConflictError.prototype.isPrototypeOf(
      await service
        .createUser({
          nome: 'Outro',
          email: 'user@example.com',
          senha: 'password123',
          role: 'USER',
        })
        .catch((e: unknown) => e as object),
    )).toBe(true);
  });

  it('should authenticate active user with valid password', async () => {
    const repo = createMockUserRepo();
    const user = makeUser({
      senha_hash: await bcrypt.hash('validPass1', 4),
    });
    vi.mocked(repo.findByEmail).mockResolvedValue(user);

    const service = new UserService(repo);
    const result = await service.authenticateUser({
      email: 'user@example.com',
      senha: 'validPass1',
    });

    expect(result.id).toBe(user.id);
    expect(result).not.toHaveProperty('senha_hash');
  });

  it('should throw UnauthorizedError for invalid password or inactive user', async () => {
    const repo = createMockUserRepo();
    const service = new UserService(repo);

    vi.mocked(repo.findByEmail).mockResolvedValueOnce(
      makeUser({ senha_hash: await bcrypt.hash('correct', 4) }),
    );
    await expect(
      service.authenticateUser({ email: 'user@example.com', senha: 'wrong' }),
    ).rejects.toBeInstanceOf(UnauthorizedError);

    vi.mocked(repo.findByEmail).mockResolvedValueOnce(
      makeUser({ ativo: false }),
    );
    await expect(
      service.authenticateUser({ email: 'user@example.com', senha: 'secret123' }),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('should list users with pagination metadata and throw NotFoundError on missing id', async () => {
    const repo = createMockUserRepo();
    vi.mocked(repo.findAll).mockResolvedValue({
      data: [makeUser({ id: 1 }), makeUser({ id: 2, email: 'two@example.com' })],
      total: 5,
    });
    vi.mocked(repo.findById).mockResolvedValue(null);

    const service = new UserService(repo);
    const page = await service.listUsers({ page: 1, limit: 2 });

    expect(page.data).toHaveLength(2);
    expect(page.meta).toEqual({
      page: 1,
      limit: 2,
      total: 5,
      totalPages: 3,
    });

    await expect(service.getUserById(999)).rejects.toBeInstanceOf(NotFoundError);
  });
});
