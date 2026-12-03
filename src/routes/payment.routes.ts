import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PaymentController } from '../controllers/payment.controller.js';
import { PagsmileGatewayClient } from '../integrations/payment-gateway.client.js';
import { prisma } from '../prisma.js';
import { PaymentRepository } from '../repositories/payment.repository.js';
import { UserRepository } from '../repositories/user.repository.js';
import {
  createPaymentBodySchema,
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
      new PagsmileGatewayClient(),
    );
  const controller = new PaymentController(paymentService);
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.post(
    '/api/payments',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['Payments'],
        summary: 'Cria uma nova transação de pagamento',
        description:
          'Persiste a transação localmente como PENDING, envia ao gateway Sandbox (Pagsmile) e atualiza os dados de retorno.',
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
        summary: 'Consulta transação por ID',
        description:
          'Retorna os detalhes da transação local e sincroniza o status sob demanda com o gateway caso esteja PENDING.',
        security: [{ bearerAuth: [] }],
        params: paymentIdParamSchema,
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
          'Retorna transações paginadas com suporte a filtro por status e pedido_id.',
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
