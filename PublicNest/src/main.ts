import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Logger } from '@nestjs/common';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  // CORS 설정
  app.enableCors({
    origin: '*',
    methods: ['GET', 'POST'],
    credentials: true,
  });

  const port = process.env.PORT ?? 3002;
  await app.listen(port);
  
  const logger = new Logger('Bootstrap');
  logger.log(`PublicNest server listening on port ${port}`);
  logger.log(`WebSocket Gateway ready for connections`);
  logger.log(`HTTP API available at http://localhost:${port}/api`);
  logger.log(`Status endpoint available at http://localhost:${port}/status/`);
}
bootstrap();

