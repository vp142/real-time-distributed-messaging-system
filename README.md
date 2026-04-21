# Realtime Distributed Messaging System

This repository is a production-style real-time messaging platform built to demonstrate how a chat product behaves when realtime delivery, asynchronous processing, persistence, and presence are treated as first-class concerns.

It combines `Socket.IO` for client delivery, `Kafka` for asynchronous message ingestion, `PostgreSQL + Prisma` for persistence, and `Redis` for pub/sub fanout and presence tracking, with a `NestJS` backend and `React + Vite` frontend on top.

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
- delivered and read receipt tracking
- in-chat search with jump-to-context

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

## Setup

From the repo root:

### 1. Start infrastructure and backend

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

## Architecture Diagram

![Architecture Diagram](docs/architecture/Architecture.png)

Message delivery follows a single write path:

1. The client sends a message over `Socket.IO`.
2. The websocket gateway publishes the message event to `Kafka`.
3. A consumer persists the message through `Prisma` into `PostgreSQL`.
4. `Redis` pub/sub fans the saved payload back out to interested app nodes.
5. `Socket.IO` emits the persisted message to chat room subscribers.
6. The frontend reconciles optimistic UI state with the confirmed saved message.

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

## UI Preview

![Login Screen Placeholder](docs/screenshots/Login-page.png)
![Chat Workspace Placeholder](docs/screenshots/Dashboard-page.png)

Replace these placeholder assets with real screenshots before sharing the repository publicly in a portfolio or application.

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
cd backend && npm test -- --runInBand
cd backend && npm run build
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
