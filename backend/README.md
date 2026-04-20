# Backend

NestJS backend for the realtime distributed messaging system.

## Responsibilities

- JWT authentication
- chat and member management
- message CRUD flows
- attachment upload handling
- websocket gateway for realtime events
- Kafka consumer for async message persistence
- Redis-backed presence and fanout
- Prisma/PostgreSQL persistence

## Useful Commands

```bash
npm install
npx prisma generate
npm run build
npm run start:dev
```

## Migrations

When running the full stack with Docker, prefer:

```bash
docker compose exec backend npx prisma migrate deploy
docker compose exec backend npx prisma generate
```

See the root [README.md](../README.md) for the full project overview and startup flow.

