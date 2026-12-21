# Deploying MerchOps on Hetzner + Coolify

This replaces the Render setup in `render.yaml`. Until cutover, Render stays live and
[`deploy-runbook.md`](deploy-runbook.md) still applies. The secrets list and the Shopify, Stripe
and Resend setup in that runbook apply here unchanged.

## What deploys where

| Piece | Where | Source |
| --- | --- | --- |
| Web (Next.js) | Coolify app | root `Dockerfile`, base directory `/`, default command |
| Worker (BullMQ) | Coolify app, same repo and Dockerfile | custom command `pnpm workers` |
| Postgres 18 | Coolify database | private Docker network |
| Redis 7 | Coolify database | private Docker network |

Web and worker share one image. Cloudflare provides DNS for `merchops.ai`.

## Before you start: commit your in-progress work

`task image:smoke` builds from your working tree, but Coolify builds from git. At the time this
was written the repository had uncommitted work that deployment depends on, including the
untracked migration `prisma/migrations/20260320152842_add_nextauth_models/`, an untracked
`migration_lock.toml`, and a modified `prisma/schema.prisma`. A database built from the committed
migrations alone would be missing the NextAuth tables. Commit that work, then re-run the smoke test,
before the first Coolify deploy.

## Verify the image locally first

```bash
task up
task image:smoke
```

The smoke test builds the image, runs `prisma migrate deploy` against a fresh empty database,
boots the web app and checks `/api/health`, and boots the worker from the same image. Fix any
failure here, not in Coolify.

## Things that differ from Render

1. **The worker needs source in the image.** The old runtime stage copied only the Next.js build
   output, so `pnpm workers` (which runs `tsx server/jobs/worker.ts`) could not start from it. The
   Dockerfile now copies the whole `apps/web` directory into the runtime image.
2. **Migrations.** Render ran `scripts/migrate.sh` inside the build command, so a migration ran on
   every build, including ones that failed later. On Coolify the web image migrates at start
   (`CMD` runs `pnpm prisma:migrate:deploy` before the server), because Coolify pre-deployment
   commands run in the old container and are skipped on the first deploy. Keep exactly one web
   replica. The worker overrides the command and never migrates.
   `scripts/migrate.sh` also marks an old failed migration (`20260123_add_performance_indexes`) as
   rolled back. If `prisma migrate status` on the restored database reports a failed migration,
   run `pnpm prisma:migrate:prod` once instead.
3. **Redis.** Render's Redis used `allkeys-lru`, which can evict queued BullMQ jobs under memory
   pressure. Run Redis with `appendonly yes` and `maxmemory-policy noeviction`.
4. **Postgres version.** Create the Coolify Postgres as version 18, matching Render. A dump from a
   newer major version cannot be restored into an older one.
5. **`ENCRYPTION_KEY` must be identical on web and worker, and must move unchanged.** On Render the
   web service generated it and the worker had it as a manual value. Copy it from the web service's
   Render environment into both Coolify apps. It encrypts stored Shopify tokens; a different value
   makes existing connections unreadable.
6. **Auth behind a proxy.** Set `AUTH_TRUST_HOST=true` and `NEXTAUTH_URL` to the public origin, as
   `render.yaml` does. Copy `NEXTAUTH_SECRET` from Render, or every session ends.
7. **Leftover platform files.** `fly.toml`, `fly-worker.toml` and `railway.json` are not used by this
   setup and were left alone.

## Coolify setup

1. Create a project `merchops`, environment `production`.
2. Add Postgres 18 and Redis 7 (settings above). Enable daily Postgres backups to R2, keep 14.
3. **Web app:** port `3000`, health check path `/api/health`, domain `merchops.ai`,
   no pre-deployment command (the image migrates at start). Environment: copy every value from the
   Render dashboard and from `render.yaml`, with `DATABASE_URL` and `REDIS_URL` set to Coolify's
   internal URLs.
4. **Worker app:** same repo and Dockerfile with Build Target `worker` (the web app uses Build Target `runner`), no domain, no port,
   no health check, one replica. It needs the same `DATABASE_URL`, `REDIS_URL`, `ENCRYPTION_KEY`
   and the AI, Shopify, Stripe and Resend variables listed under the worker in `render.yaml`.
5. Set memory limits on both apps.

## Cutover

1. Lower DNS TTL to 60 seconds the day before.
2. Rehearse on a staging hostname with a real dump:

   ```bash
   pg_dump --format=custom --no-owner --no-acl "$RENDER_EXTERNAL_DATABASE_URL" -f merchops.dump
   pg_restore --no-owner --no-acl --clean --if-exists -d "$NEW_DATABASE_URL" merchops.dump
   ```

   Check `prisma migrate status`, sign in, and open a connected Shopify store. Time the restore:
   that is your downtime.
3. Suspend the Render web service and worker so nothing writes, and let in-flight jobs finish
   first. Merchants may be mid-approval, so choose a quiet time.
4. Final dump and restore, switch DNS, then sign in, load opportunities, and run a worker job.
5. Update everything that pins the old host: the Shopify app's URLs, OAuth redirect URIs and
   webhook endpoints, the Stripe webhook endpoint, Google OAuth redirect URIs, and any Resend
   settings.
6. Keep Render suspended (not deleted) for a week. Rollback is DNS back plus resume.

## Operate

- Rehearse a database restore monthly. A backup that has not been restored is not a backup.
- Cap Docker log size in `/etc/docker/daemon.json` (`max-size` 10m, `max-file` 3).
- Alert on disk, memory and failed deploys, from outside the server.
- Apply Coolify updates and OS security updates monthly.
