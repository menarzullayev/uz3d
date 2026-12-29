import 'reflect-metadata';
import { Controller, Get, Module, ServiceUnavailableException, StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { network } from '@uz3d/game/network';
import { Auth, AuthController, SessionGuard } from './auth.ts';
import { ClickController } from './click.ts';
import { Db } from './db.ts';
import { FaultsController } from './faults.ts';
import { Limit } from './limit.ts';
import { Moderation, ModerationController } from './moderation.ts';
import { Pay, PayController } from './pay.ts';
import { PaymeController } from './payme.ts';
import { Privacy, PrivacyController } from './privacy.ts';
import { configuredIssuers, IdTokens, PROVIDERS } from './providers.ts';
import { RaceController } from './race.ts';
import { StaffController } from './staff.ts';

@Controller()
class HealthController {
  constructor(private readonly db: Db) {}
  @Get('health')
  async health() {
    if (!(await this.db.alive())) throw new ServiceUnavailableException('database');
    return { ok: true };
  }
}

@Module({
  controllers: [
    HealthController,
    AuthController,
    ModerationController,
    StaffController,
    PrivacyController,
    RaceController,
    PayController,
    ClickController,
    PaymeController,
    FaultsController,
  ],
  providers: [Db, Auth, SessionGuard, Moderation, Privacy, Pay],
})
class AppModule {}

export async function createApp(issuers = configuredIssuers()): Promise<NestFastifyApplication> {
  for (const p of PROVIDERS)
    if (!issuers[p]) console.warn(`${p.toUpperCase()}_CLIENT_ID is not set: ${p} login is off`);
  const app = await NestFactory.create<NestFastifyApplication>(
    { module: AppModule, providers: [{ provide: IdTokens, useValue: new IdTokens(issuers) }] },
    // the client address comes from the proxy's X-Forwarded-For, and only a proxy at these addresses is believed: by
    // default one on this machine; a proxy in another container needs its network named
    new FastifyAdapter({ bodyLimit: 256 * 1024, trustProxy: process.env.API_TRUST_PROXY || 'loopback' }),
    {
      logger: ['error', 'warn'],
      abortOnError: false,
    },
  );
  // Payme sends its JSON as text/json
  const fastify = app.getHttpAdapter().getInstance();
  const json = fastify.getDefaultJsonParser('error', 'error');
  // what is not JSON reaches Payme's handler as nothing: it has its own answer for that
  fastify.addContentTypeParser('text/json', { parseAs: 'string' }, (req, body, done) =>
    json(req, body as string, (e, value) => done(null, e ? undefined : value)),
  );
  // Before anything touches the database: one address must not take all its connections.
  const requests = new Limit(Number(process.env.API_REQUEST_LIMIT ?? 600), 60_000);
  // one subscriber can hold a whole IPv6 /48 of 65536 networks
  const wide = new Limit(10 * Number(process.env.API_REQUEST_LIMIT ?? 600), 60_000);
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRequest', (req, reply, done) => {
      if (requests.take(network(req.ip)) && wide.take(network(req.ip, 48))) return done();
      reply.code(429).send({ statusCode: 429, message: 'too many requests' });
    });
  // The staff's routes are for the network of the house. The proxy keeps them from the internet; behind a proxy they
  // also ask for the word that only its house port says, so that one broken rule there does not open them. Asked of
  // the route that was matched, not of the address as it was written.
  if (process.env.API_TRUST_PROXY)
    fastify.addHook('onRequest', (req, reply, done) => {
      if (/^\/(mod|staff)(\/|$)/.test(req.routeOptions.url ?? '') && req.headers['x-uz3d-house'] !== '1')
        reply.code(404).send({ statusCode: 404, message: 'Not Found' });
      else done();
    });
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  // the game page is served from another origin; no cookies are used, so no credentials are allowed across
  const origins = process.env.API_CORS_ORIGINS?.split(',').filter(Boolean);
  if (origins?.length)
    app.enableCors({
      origin: origins,
      methods: ['GET', 'POST', 'DELETE'],
      // what the moderators' page reads beside the list
      exposedHeaders: ['X-Total-Count', 'X-Oldest-Unread-Since', 'X-Oldest-Unread-Kind'],
    });
  app.enableShutdownHooks();
  return app;
}
