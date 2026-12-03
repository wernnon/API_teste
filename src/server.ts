import 'dotenv/config';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorHandler, notFoundHandler } from './utils/error-handler.js';

const healthQuerySchema = z.object({
  probe: z.enum(['liveness', 'readiness']).optional(),
});

const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  probe: z.enum(['liveness', 'readiness']),
  uptimeSeconds: z.number(),
  timestamp: z.string(),
});

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cors, {
    origin: true,
  });

  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  app.get(
    '/health',
    {
      schema: {
        tags: ['Health'],
        summary: 'Verifica a integridade do servidor',
        description: 'Retorna o status operacional da API de pagamentos.',
        querystring: healthQuerySchema,
        response: {
          200: healthResponseSchema,
        },
      },
    },
    async (request) => {
      const probe = request.query.probe ?? 'liveness';
      return {
        status: 'ok' as const,
        service: 'payment-api',
        probe,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      };
    },
  );

  return app;
}

async function start(): Promise<void> {
  const port = Number(process.env.PORT ?? 3333);
  const host = process.env.HOST ?? '0.0.0.0';
  const app = await buildApp();

  try {
    await app.listen({ port, host });
    app.log.info(`Payment API running on http://${host}:${port}`);
  } catch (error) {
    app.log.error(error, 'Failed to start server');
    process.exit(1);
  }
}

const entrypoint = process.argv[1];
if (entrypoint && import.meta.url === pathToFileURL(realpathSync(entrypoint)).href) {
  void start();
}
