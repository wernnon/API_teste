import { Role } from '@prisma/client';
import { z } from 'zod';

export const roleSchema = z.nativeEnum(Role);

export const createUserBodySchema = z
  .object({
    nome: z.string().trim().min(2, 'Nome deve ter pelo menos 2 caracteres').max(120),
    email: z.string().trim().toLowerCase().email('E-mail inválido'),
    senha: z.string().min(6, 'Senha deve ter pelo menos 6 caracteres').max(100),
    role: roleSchema.optional().default(Role.USER),
  })
  .meta({
    example: {
      nome: 'Maria Oliveira',
      email: 'maria.oliveira@exemplo.com',
      senha: 'SenhaForte123',
      role: 'USER',
    },
  });

export const registerUserBodySchema = z
  .object({
    nome: z.string().trim().min(2, 'Nome deve ter pelo menos 2 caracteres').max(120),
    email: z.string().trim().toLowerCase().email('E-mail inválido'),
    senha: z.string().min(6, 'Senha deve ter pelo menos 6 caracteres').max(100),
  })
  .meta({
    example: {
      nome: 'João Silva',
      email: 'joao.silva@exemplo.com',
      senha: 'SenhaForte123',
    },
  });

export const loginBodySchema = z
  .object({
    email: z.string().trim().toLowerCase().email('E-mail inválido'),
    senha: z.string().min(1, 'Senha é obrigatória'),
  })
  .meta({
    example: {
      email: 'joao.silva@exemplo.com',
      senha: 'SenhaForte123',
    },
  });

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().optional(),
});

export const userPublicSchema = z.object({
  id: z.number().int(),
  nome: z.string(),
  email: z.string().email(),
  role: roleSchema,
  ativo: z.boolean(),
  criado_em: z.coerce.date(),
});

export const paginationMetaSchema = z.object({
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
  totalPages: z.number().int(),
});

export const listUsersResponseSchema = z.object({
  data: z.array(userPublicSchema),
  meta: paginationMetaSchema,
});

export const loginResponseSchema = z.object({
  token: z.string(),
  user: userPublicSchema,
});

export const errorResponseSchema = z
  .object({
    status: z.literal('error'),
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  })
  .meta({
    example: {
      status: 'error',
      code: 'VALIDATION_ERROR',
      message: 'Validation failed',
      details: [{ field: 'email', message: 'E-mail inválido' }],
    },
  });

export type CreateUserInput = z.infer<typeof createUserBodySchema>;
export type RegisterUserInput = z.infer<typeof registerUserBodySchema>;
export type LoginInput = z.infer<typeof loginBodySchema>;
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type UserPublic = z.infer<typeof userPublicSchema>;
