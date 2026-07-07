# ChatSphere

ChatSphere is a MERN real-time chat app with JWT auth, private and group messaging, Socket.io presence, read receipts, typing indicators, and Cloudinary-backed file sharing.

## Quick Start

1. Install dependencies:

   ```bash
   npm run install:all
   ```

2. Copy environment files:

   ```bash
   copy server\.env.example server\.env
   copy client\.env.example client\.env
   ```

3. Fill `server/.env` with MongoDB, JWT, and Cloudinary credentials.

4. Run both apps:

   ```bash
   npm run dev
   ```

Client: `http://localhost:5173`  
Server: `http://localhost:5000`

## Test Coverage Targets

The implementation maps to the supplied checklist:

- Auth: signup, login, JWT persistence, protected routes, logout presence cleanup.
- Presence: multi-tab online tracking, last seen, reconnect handling.
- Messaging: private conversations, persistence, ordering, pagination, XSS-safe rendering.
- Receipts: sent, delivered, read, bulk read on open, group `readBy`.
- Files: image/file upload validation, Cloudinary upload, failure UI, persisted file cards.
- Groups: create, add/remove members, admin checks, leave, access isolation.
- Typing: scoped private and group typing indicators.
- Security: JWT socket handshake, membership checks, rate-limited auth, CORS, Helmet, `.env` ignored.
