# 0017 Private seller trials

Superseded by [ADR 0018](0018-shared-guest-store.md).

Date 2026-12-15 (Asia/Saigon). Owner is the requesting contributor, assisted
by Codex. Reviewers are Mai for backend and Huy for frontend.

## Context

The team wants guests to run live analyses and use every ordinary seller tool
without overwriting the presentation store or another visitor's work.
This supersedes the read-only behavior in [ADR 0015](0015-guest-store-access.md).

## Decision

- The backend selects an active template using GUEST_USER_ID. A guest login
  takes a repeatable-read snapshot of that store in the sellens_demo schema.
  The trial ID is the guest account ID. No new real accounts, stores or
  credentials are created. The source login keeps its normal ownership.
- API authentication resolves this ID from the session. The request database
  adapter uses a transaction-local search path containing only pg_catalog and
  sellens_demo. Its scoped views isolate tables by trial and preserve source
  product and analysis IDs. The same seller APIs and ML service handle edits,
  imports, archiving, analyses and work. Admin endpoints remain restricted.
- A guest can only access their own trial for one hour. Tabs sharing the cookie
  share the trial. Deleting the session cascades to the copy. Expired sessions
  are inaccessible immediately and are collected on subsequent guest logins.

## Consequences

- Run migration 010 before deploying the backend and frontend. The app role
  needs access to the new schema. Use the same database role for migration and
  runtime or provision equivalent permissions. A prior guest must sign in again.
- Use a small, public-safe template. Each trial copies catalog and saved history
  once, consumes database storage and can incur normal ML usage. Monitor Neon
  capacity and size the template for the expected audience.
- Persisted seller data, administrative totals and the training source stay
  separate. Keep the demo mirrors and views in sync when changing mirrored
  tables. Route seller data access through request-db, including new handlers.
- Test isolation with backend/tests/guest-workspaces.sql on a disposable
  migrated database. Check guest login, live analysis and cleanup after deploy.
