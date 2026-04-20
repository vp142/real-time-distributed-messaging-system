# Distributed Real-Time Messaging System

A scalable, event-driven messaging system built using Kafka, Redis, and WebSockets to support real-time communication and high-concurrency workloads.

---

## 🚀 Overview

This project demonstrates how to design and implement a distributed messaging system capable of handling real-time communication across multiple users and services.

The system is built using an event-driven architecture where services communicate asynchronously via Kafka, enabling high scalability and fault tolerance.

---

## 🏗️ Architecture

The system consists of the following core components:

- **API Layer (NestJS)**  
  Handles incoming client requests and message creation.

- **Kafka (Event Streaming)**  
  Acts as the central message broker for asynchronous communication between services.

- **Consumers (Worker Services)**  
  Process incoming messages from Kafka topics and handle business logic.

- **Redis (Caching & Presence)**  
  Stores user presence (online/offline) and improves performance with caching.

- **WebSockets (Real-Time Layer)**  
  Enables instant message delivery to connected clients.

---

## 🔁 Flow

1. Client sends message via REST API
2. API publishes event to Kafka topic
3. Consumer service processes the message
4. Message is stored (DB layer if applicable)
5. WebSocket server pushes message to recipient
6. Redis tracks user presence for delivery optimization

---

## ✨ Features

- Real-time messaging using WebSockets
- Event-driven architecture with Kafka
- Scalable message processing via consumers
- Redis-based caching and user presence tracking
- Decoupled services for better maintainability
- Fault-tolerant communication between components

---

## 🛠️ Tech Stack

- **Backend:** Node.js (NestJS), TypeScript  
- **Messaging:** Kafka  
- **Caching:** Redis  
- **Real-time:** WebSockets (Socket.IO)  
- **Database:** PostgreSQL (if used)  
- **Containerization:** Docker  

---

## ⚙️ Setup & Installation

### Prerequisites

- Node.js
- Docker & Docker Compose

---

### Steps

```bash
# Clone the repository
git clone https://github.com/YOUR_USERNAME/YOUR_REPO.git

# Navigate into project
cd YOUR_REPO

# Start services (Kafka, Redis, etc.)
docker-compose up -d

# Install dependencies
npm install

# Start the server
npm run start:dev