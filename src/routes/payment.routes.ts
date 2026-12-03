import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PaymentController } from '../controllers/payment.controller.js';
import { JuntosSeFazClient } from '../integrations/juntos-se-faz/juntos-se-faz.client.js';
import { prisma } from '../prisma.js';
import { PaymentRepository } from '../repositories/payment.repository.js';
import { UserRepository } from '../repositories/user.repository.js';
import {
  createPaymentBodySchema,
  getPaymentQuerySchema,
  listPaymentsQuerySchema,
  listPaymentsResponseSchema,
  paymentIdParamSchema,
  paymentResponseSchema,
} from '../schemas/payment.schema.js';
import { errorResponseSchema } from '../schemas/user.schema.js';
import { PaymentService } from '../services/payment.service.js';
import { authenticate } from '../utils/auth.middleware.js';

export interface PaymentRoutesOptions {
  paymentService?: PaymentService;
}

export async function paymentRoutes(
  app: FastifyInstance,
  options: PaymentRoutesOptions,
): Promise<void> {
  const paymentService =
    options.paymentService ??
    new PaymentService(
      new PaymentRepository(prisma),
      new UserRepository(prisma),
      new JuntosSeFazClient(),
    );
  const controller = new PaymentController(paymentService);
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.post(
    '/api/payments',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['Payments'],
        summary: 'Cria uma nova transação de pagamento (Juntos Se Faz Staging)',
        description:
          'Persiste a transação localmente como PENDING, envia ao ambiente Staging do gateway Juntos Se Faz (suportando status simulados pending, approved, declined, failed) e armazena gateway_transaction_id e pix_code.',
        security: [{ bearerAuth: [] }],
        body: createPaymentBodySchema,
        response: {
          201: paymentResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
          422: errorResponseSchema,
          500: errorResponseSchema,
          502: errorResponseSchema,
          503: errorResponseSchema,
        },
      },
    },
    controller.create,
  );

  typedApp.get(
    '/api/payments/:id',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['Payments'],
        summary: 'Consulta transação por ID (Juntos Se Faz Staging)',
        description:
          'Retorna os detalhes da transação local (incluindo pix_code e gateway_transaction_id) e, quando refresh=true e status PENDING, sincroniza com o ambiente Staging do Juntos Se Faz.',
        security: [{ bearerAuth: [] }],
        params: paymentIdParamSchema,
        querystring: getPaymentQuerySchema,
        response: {
          200: paymentResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          500: errorResponseSchema,
        },
      },
    },
    controller.getById,
  );

  typedApp.get(
    '/api/payments',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['Payments'],
        summary: 'Lista histórico de pagamentos',
        description:
          'Retorna transações paginadas com suporte a filtro por status (PENDING, APPROVED, DECLINED, FAILED, REFUNDED) e pedido_id.',
        security: [{ bearerAuth: [] }],
        querystring: listPaymentsQuerySchema,
        response: {
          200: listPaymentsResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          500: errorResponseSchema,
        },
      },
    },
    controller.list,
  );
}
