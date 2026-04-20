# Realtime Distributed Messaging System

A full-stack realtime messaging application built to demonstrate event-driven system design with a modern chat product on top of it.

The project combines:
- `NestJS` for the backend API and websocket gateway
- `PostgreSQL` with `Prisma` for persistence
- `Kafka` for asynchronous message ingestion
- `Redis` for presence tracking and pub/sub fanout
- `Socket.IO` for realtime delivery
- `React + Vite` for the frontend workspace

## What This Project Does

This app supports direct and group conversations with a production-style messaging flow:

- user authentication
- direct chat creation by user search
- group chat creation and management
- realtime message delivery
- typing indicators and presence
- optimistic sending with retry handling
- message pagination
- replies, edits, deletes, and reactions
- file attachments
- delivered/read receipt refinement
- in-chat search with jump-to-context

## Architecture

At a high level, the write path works like this:

1. The frontend sends a message over Socket.IO.
2. The backend gateway accepts the event and publishes it to Kafka.
3. A Kafka consumer persists the message through Prisma/PostgreSQL.
4. Redis pub/sub broadcasts the saved message payload.
5. Socket.IO emits the final saved message to the relevant chat room.
6. Clients reconcile optimistic UI state with the confirmed message.

Supporting flows such as presence, typing, read receipts, message updates, and reactions are delivered through websocket room events.

## Tech Stack

### Backend
- `NestJS`
- `TypeScript`
- `Prisma`
- `PostgreSQL`
- `Kafka`
- `Redis`
- `Socket.IO`

### Frontend
- `React`
- `TypeScript`
- `Vite`
- `Socket.IO Client`

### Infrastructure
- `Docker Compose`
- `nginx`

## Quick Start

From the repo root:

```bash
docker compose up -d --build postgres redis zookeeper kafka backend nginx
docker compose exec backend npx prisma migrate deploy
docker compose exec backend npx prisma generate
cd frontend
npm install
npm run dev
```

Open:
- frontend: `http://localhost:5173`
- backend via nginx: `http://localhost:3000`

## Key Features Implemented

### Messaging
- asynchronous message creation through Kafka
- optimistic UI placeholders with retry flow
- message replies
- edit and delete actions
- emoji reactions
- attachment upload and rendering

### Conversations
- direct chat reuse between the same two users
- group chat creation with selected members
- group rename
- add/remove group members
- leave group

### Realtime UX
- presence tracking
- typing indicators
- explicit room join/leave handling
- delivered/read state updates
- live message/reaction/edit/delete synchronization

### Navigation and History
- paginated message history
- automatic loading of older messages when scrolling to the top
- scroll-position preservation while prepending history
- in-chat search with context loading and jump-to-message

### UI
- modern responsive chat workspace
- mobile sidebar drawer
- grouped messages and date dividers
- attachment cards and reply previews

## Repository Structure

```text
.
├── backend/         NestJS API, websocket gateway, Prisma schema, Kafka consumer
├── frontend/        React/Vite chat client
├── docker-compose.yml
└── nginx.conf
```

## Running the Project

### 1. Start infrastructure and backend

From the repo root:

```bash
docker compose up -d --build postgres redis zookeeper kafka backend nginx
```

### 2. Apply database migrations

Run Prisma inside the backend container so Docker hostnames resolve correctly:

```bash
docker compose exec backend npx prisma migrate deploy
docker compose exec backend npx prisma generate
```

### 3. Start the frontend locally

```bash
cd frontend
npm install
npm run dev
```

Open:
- frontend: `http://localhost:5173`
- backend via nginx: `http://localhost:3000`

## Environment Variables

- Backend variables are documented in [backend/.env.example](./backend/.env.example).
- Frontend environment setup is documented in [frontend/.env.example](./frontend/.env.example).
- For the Docker-based local setup, the backend uses container hostnames such as `postgres`, `redis`, and `kafka`.
- For host-side Prisma commands, override `DATABASE_URL` to use `localhost` instead of Docker hostnames, or run Prisma inside the backend container.

## Demo Account

If the database is fresh, create a user first:

```bash
curl -X POST http://localhost:3000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"User 1","email":"user1@example.com","password":"password123"}'
```

Then sign in with:
- `user1@example.com`
- `password123`

## Development Notes

- The backend container uses Docker hostnames like `postgres`, `redis`, and `kafka`.
- Prisma migrations should be run inside the backend container unless you override `DATABASE_URL` on your host.
- The frontend currently talks to `http://localhost:3000`.
- Uploaded files are served from the backend under `/uploads`.

## Troubleshooting

- If Prisma cannot reach `postgres:5432` from your host terminal, run it inside Docker with `docker compose exec backend ...`.
- If the frontend shows network errors after schema changes, rerun Prisma in the backend container and restart `backend` and `nginx`.

## Verification

Recent project checks that pass:

```bash
cd backend && npm run build
cd frontend && npm run lint
cd frontend && npm run build
```

## Suggested Next Steps

Strong follow-up features for the project:

- notification preferences and muted chats
- unread divider and jump-to-latest control
- global search across chats
- drag-and-drop uploads and paste-to-upload
- moderation tools such as block/report
- richer presence such as last seen and multi-device state
