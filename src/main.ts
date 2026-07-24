import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  Logger.log(
    `Rate-limiter demo listening on http://localhost:${port}`,
    'Bootstrap',
  );
  Logger.log(
    'Try: POST /v1/messages  (Authorization: Bearer sk_test_free)',
    'Bootstrap',
  );
  Logger.log('Metrics: GET /metrics', 'Bootstrap');
}
void bootstrap();
