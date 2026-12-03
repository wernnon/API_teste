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

export const payerSchema = z.object({
  nome: z.string().trim().min(2, 'Nome do pagador é obrigatório').max(120),
  email: z.string().trim().toLowerCase().email('E-mail do pagador inválido'),
  telefone: z
    .string()
    .trim()
    .regex(/^\d{10,15}$/, 'Telefone deve conter entre 10 e 15 dígitos numéricos'),
  documento_tipo: z.enum(['CPF', 'CNPJ']).default('CPF'),
  documento_numero: z
    .string()
    .trim()
    .regex(/^\d{11}$|^\d{14}$/, 'Documento deve conter 11 (CPF) ou 14 (CNPJ) dígitos'),
});

export const createPaymentBodySchema = z
  .object({
    pedido_id: z.string().trim().min(1, 'pedido_id é obrigatório').max(64),
    valor: z
      .number()
      .int('Valor deve ser um número inteiro em centavos')
      .positive('Valor deve ser estritamente positivo'),
    metodo_pagamento: paymentMethodSchema,
    gateway: paymentGatewaySchema.optional().default(PaymentGateway.PAGSMILE),
    descricao: z
      .string()
      .trim()
      .min(2)
      .max(128)
      .optional()
      .default('Pagamento de pedido'),
    pagador: payerSchema,
  })
  .meta({
    example: {
      pedido_id: 'ORD-2026-0001',
      valor: 15000,
      metodo_pagamento: 'PIX',
      gateway: 'PAGSMILE',
      descricao: 'Assinatura Plano Pro',
      pagador: {
        nome: 'João Silva',
        email: 'joao.silva@exemplo.com',
        telefone: '5511987654321',
        documento_tipo: 'CPF',
        documento_numero: '11032341882',
      },
    },
  });

export const paymentIdParamSchema = z.object({
  id: z.coerce.number().int().positive('ID da transação inválido'),
});

export const listPaymentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  status: transactionStatusSchema.optional(),
  pedido_id: z.string().trim().optional(),
});

export const paymentResponseSchema = z.object({
  id: z.number().int(),
  pedido_id: z.string(),
  usuario_id: z.number().int(),
  gateway: paymentGatewaySchema,
  gateway_transaction_id: z.string().nullable(),
  valor: z.number().int(),
  metodo_pagamento: paymentMethodSchema,
  status: transactionStatusSchema,
  dados_resposta: z.unknown().nullable(),
  criado_em: z.coerce.date(),
  atualizado_em: z.coerce.date(),
});

export const listPaymentsResponseSchema = z.object({
  data: z.array(paymentResponseSchema),
  meta: paginationMetaSchema,
});

export type CreatePaymentInput = z.infer<typeof createPaymentBodySchema>;
export type PaymentIdParam = z.infer<typeof paymentIdParamSchema>;
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
export type PaymentResponse = z.infer<typeof paymentResponseSchema>;
