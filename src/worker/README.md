# src/worker

Entry point for the background worker process (`pnpm worker`), separate from the Next.js server.
It connects to Redis and runs BullMQ workers for the queues defined in `src/server/jobs`.
Phase 1 ships a 30-second heartbeat job to prove the wiring.
