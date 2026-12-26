import 'reflect-metadata';
import { Controller, Get, Module, ServiceUnavailableException, StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { network } from '@uz3d/game/network';
import { Auth, AuthController, SessionGuard } from './auth.ts';
import { Db } from './db.ts';
import { Limit } from './limit.ts';

@Controller()
class HealthController {
  constructor(private readonly db: Db) {}
  @Get('health')
  async health() {
    if (!(await this.db.alive())) throw new ServiceUnavailableException('database');
    return { ok: true };
  }
}

@Module({ controllers: [HealthController, AuthController], providers: [Db, Auth, SessionGuard] })
class AppModule {}

export async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    // the client address comes from the tunnel's X-Forwarded-For, and only the tunnel on this machine is believed
    new FastifyAdapter({ bodyLimit: 256 * 1024, trustProxy: 'loopback' }),
    {
      logger: ['error', 'warn'],
      abortOnError: false,
    },
  );
  // Before anything touches the database: one address must not take all its connections.
  const requests = new Limit(Number(process.env.API_REQUEST_LIMIT ?? 600), 60_000);
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRequest', (req, reply, done) => {
      if (requests.take(network(req.ip))) return done();
      reply.code(429).send({ statusCode: 429, message: 'too many requests' });
    });
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  // the game page is served from another origin; no cookies are used, so no credentials are allowed across
  const origins = process.env.API_CORS_ORIGINS?.split(',').filter(Boolean);
  if (origins?.length) app.enableCors({ origin: origins, methods: ['GET', 'POST'] });
  app.enableShutdownHooks();
  return app;
}
