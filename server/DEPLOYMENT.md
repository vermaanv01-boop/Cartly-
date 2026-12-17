# Cartly Server Deployment Notes

## Required environment variables
- `DB_URL` (required): MongoDB connection string. Must point to a MongoDB deployment that supports transactions (replica set or sharded cluster). Example: `mongodb://127.0.0.1:27017/cartly` (replica set member) / Atlas replica set URI.
- `JWT_SECRET` (required): strong random secret for JWT signing/verification.
- `JWT_EXPIRES_IN` (optional): token lifetime, default `1d`.
- `CORS_ORIGINS` (optional): comma-separated allowed browser origins. Default: `http://localhost:3000,http://localhost:5173,http://127.0.0.1:3000`.
- `PORT` (optional): HTTP port, default `3002`.
- `NODE_ENV` (optional): `production` recommended in deployment; affects error detail exposure and rate limiting.

## MongoDB transaction requirement
Order creation/cancellation and user deletion use MongoDB transactions. `DB_URL` must connect to a replica set or sharded cluster that supports transactions. Standalone MongoDB will fail transaction-backed operations (order creation asserts transaction support).

## Startup
- `npm start` runs `node server.js`.
- Server exits with non-zero code on startup failure (missing/invalid DB connection, etc.).

## Security/ops notes
- No secrets are committed; use environment variables / secret manager.
- Rate limiting is enabled outside `NODE_ENV=test`.
- CORS is allowlist-based (`CORS_ORIGINS`).
- Production error responses hide internal error details.
- `/api-docs` serves Swagger UI.

## Verification commands
- `npm run check`  (syntax check + middleware casing guard)
- `npm run test:phasea`
- `npm run test:phaseb`
- `npm run test:phasec`
- `npm test` (full suite)
