import 'reflect-metadata';
import { Controller, Get, Module, ServiceUnavailableException, StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Db } from './db.ts';

@Controller()
class HealthController {
  constructor(private readonly db: Db) {}
  @Get('health')
  async health() {
    if (!(await this.db.alive())) throw new ServiceUnavailableException('database');
    return { ok: true };
  }
}

@Module({ controllers: [HealthController], providers: [Db] })
class AppModule {}

export async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ bodyLimit: 256 * 1024 }),
    {
      logger: ['error', 'warn'],
      abortOnError: false,
    },
  );
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableShutdownHooks();
  return app;
}
