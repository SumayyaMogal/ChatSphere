# ChatSphere

ChatSphere is a MERN real-time chat app with JWT auth, Gmail OTP signup, private and group messaging, Socket.io presence, read receipts, typing indicators, profile password changes, and Cloudinary-backed file sharing.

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

3. Fill `server/.env` with MongoDB, JWT, Gmail app password, and Cloudinary credentials.

4. Run both apps:

   ```bash
   npm run dev
   ```

Client: `http://localhost:5173`  
Server: `http://localhost:5000`

For LAN testing from another laptop:

```bash
npm run dev:lan
```

Then open `http://<your-computer-ip>:5173` on the other device.

## Environment

Important server variables:

```env
PORT=5000
MONGO_URI=mongodb+srv://...
JWT_SECRET=replace_with_a_long_random_secret
CLIENT_URL=http://localhost:5173,http://127.0.0.1:5173
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
MAX_FILE_MB=10
GMAIL_USER=your_gmail_address@gmail.com
GMAIL_APP_PASSWORD=your_16_character_google_app_password
```

Use a Google App Password for `GMAIL_APP_PASSWORD`, not your normal Gmail password.

## Regression Checks

Run the automated API/socket regression suite:

```bash
node server\scripts\regression.js
```

The suite creates temporary users, exercises auth, conversations, typing, groups, socket authorization, and cleans up test data afterward.

## Test Coverage Targets

The implementation maps to the supplied checklist:

- Auth: OTP signup, login, JWT persistence, protected routes, logout, password change.
- Presence: multi-tab online tracking, last seen, reconnect handling.
- Messaging: private conversations, persistence, ordering, pagination, XSS-safe rendering.
- Receipts: sent, delivered, read, bulk read on open, group `readBy`.
- Files: image/file upload validation, Cloudinary upload, failure UI, persisted file cards.
- Groups: create, add/remove members, admin checks, leave, access isolation.
- Typing: scoped private and group typing indicators.
- Security: JWT socket handshake, membership checks, rate-limited auth, CORS, Helmet, `.env` ignored.
