import {
  PaymentGateway,
  PaymentMethod,
  TransactionStatus,
} from '@prisma/client';
import { z } from 'zod';
import { paginationMetaSchema } from './user.schema.js';

export const paymentGatewaySchema = z.nativeEnum(PaymentGateway);
export const paymentMethodSchema = z.nativeEnum(PaymentMethod);
export const transactionStatusSchema = z.nativeEnum(TransactionStatus);
export const juntosDesiredStatusSchema = z.enum([
  'pending',
  'approved',
  'declined',
  'failed',
]);

export const payerSchema = z.object({
  nome: z.string().trim().min(2, 'Nome do pagador é obrigatório').max(120),
  email: z.string().trim().toLowerCase().email('E-mail do pagador inválido'),
  telefone: z
    .string()
    .trim()
    .regex(/^\d{10,15}$/, 'Telefone deve conter entre 10 e 15 dígitos numéricos')
    .optional(),
  documento_tipo: z.enum(['CPF', 'CNPJ']).default('CPF'),
  documento_numero: z
    .string()
    .trim()
    .regex(/^\d{11}$|^\d{14}$/, 'Documento deve conter 11 (CPF) ou 14 (CNPJ) dígitos')
    .optional(),
});

export const createPaymentBodySchema = z
  .object({
    pedido_id: z.string().trim().min(1, 'pedido_id é obrigatório').max(64),
    amount: z
      .number()
      .finite('amount deve ser um número válido')
      .positive('amount deve ser estritamente positivo'),
    currency: z.literal('BRL').optional().default('BRL'),
    metodo_pagamento: paymentMethodSchema,
    descricao: z
      .string()
      .trim()
      .min(2)
      .max(128)
      .optional()
      .default('Pagamento de pedido'),
    desired_status: juntosDesiredStatusSchema.optional(),
    pagador: payerSchema.optional(),
  })
  .meta({
    example: {
      pedido_id: 'ORD-2026-0001',
      amount: 39.9,
      currency: 'BRL',
      metodo_pagamento: 'PIX',
      descricao: 'Assinatura Plano Pro',
      desired_status: 'pending',
      pagador: {
        nome: 'João Silva',
        email: 'joao.silva@exemplo.com',
      },
    },
  });

export const paymentIdParamSchema = z.object({
  id: z.coerce.number().int().positive('ID da transação inválido'),
});

export const getPaymentQuerySchema = z.object({
  refresh: z.coerce.boolean().optional().default(true),
});

export const listPaymentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  status: transactionStatusSchema.optional(),
  pedido_id: z.string().trim().optional(),
});

export const paymentResponseSchema = z
  .object({
    id: z.number().int(),
    pedido_id: z.string(),
    usuario_id: z.number().int(),
    gateway: paymentGatewaySchema,
    gateway_transaction_id: z.string().nullable(),
    valor: z.number().positive(),
    metodo_pagamento: paymentMethodSchema,
    status: transactionStatusSchema,
    pix_code: z.string().nullable(),
    dados_resposta: z.unknown().nullable(),
    criado_em: z.coerce.date(),
    atualizado_em: z.coerce.date(),
  })
  .meta({
    example: {
      id: 1,
      pedido_id: 'ORD-2026-0001',
      usuario_id: 1,
      gateway: 'JUNTOS_SE_FAZ',
      gateway_transaction_id: 'payments_0123456789abcdef',
      valor: 39.9,
      metodo_pagamento: 'PIX',
      status: 'APPROVED',
      pix_code: 'SIMULATED_PIX_NOT_PAYABLE_payments_0123456789abcdef',
      dados_resposta: {
        id: 'payments_0123456789abcdef',
        type: 'payments',
        status: 'approved',
        environment: 'staging',
        simulated: true,
      },
      criado_em: '2026-12-03T12:00:00.000Z',
      atualizado_em: '2026-12-03T12:00:01.000Z',
    },
  });

export const listPaymentsResponseSchema = z.object({
  data: z.array(paymentResponseSchema),
  meta: paginationMetaSchema,
});

export type CreatePaymentInput = z.infer<typeof createPaymentBodySchema>;
export type PaymentIdParam = z.infer<typeof paymentIdParamSchema>;
export type GetPaymentQuery = z.infer<typeof getPaymentQuerySchema>;
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
export type PaymentResponse = z.infer<typeof paymentResponseSchema>;
