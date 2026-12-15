# 0015 Guest access to a designated store

Date 2026-12-15 (Asia/Saigon). Owner is the requesting contributor, assisted by Codex.
Reviewers are Mai for backend and Huy for frontend.

The read-only scope was superseded by [ADR 0017](0017-isolated-guest-workspaces.md).

## Context

Visitors need one-click access to the same demo catalog and saved analyses.
Several visitors may be using the store at the same time.

## Decision

The operator opts in a dedicated demo owner using the backend GUEST_USER_ID.
Each visitor receives a separate one-hour, read-only session. The backend
hashes the scope prefix along with the token, checks the configured ID, active
reviewer role and active store for each request, and preserves store scoping.
Guests can also ask the read-only assistant and sign out. Existing owner logins
keep their normal permissions. No password or schema change is required.

## Consequences

Treat the entire selected store, including exported data and history, as public.
Use only demo data. Removing the setting disables guest access on the next
backend request. Re-enabling the same ID may restore unexpired sessions.
