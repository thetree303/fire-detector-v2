import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
if (existsSync('.env')) {
    process.loadEnvFile('.env');
}
function getLocalIp() {
    const nets = networkInterfaces();
    for (const name of Object.keys(nets)) {
        for (const net of nets[name] ?? []) {
            if (net.family === 'IPv4' && !net.internal) {
                return net.address;
            }
        }
    }
    return '127.0.0.1';
}
async function bootstrap() {
    const app = await NestFactory.create(AppModule);
    app.enableShutdownHooks();
    const allowedOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
    app.enableCors({
        origin: allowedOrigins,
        credentials: true,
    });
    const port = Number(process.env.PORT ?? 8080);
    await app.listen(port, '0.0.0.0');
    console.log(`Server HTTP: http://${getLocalIp()}:${port}`);
}
await bootstrap();
//# sourceMappingURL=main.js.map