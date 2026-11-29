# 0013 Archive products without discarding analyses

Date 2026-11-24 (Asia/Saigon).
Owner requesting contributor, Codex-assisted.

## Context

Store owners need to remove unused products from their active catalog. Saved
analyses contain immutable inputs and evidence. Recommendations retain their
original content and task history.

## Decision

The authenticated owner's product DELETE sets `products.archived_at`. The catalog
defaults to active products, and the **Đã lưu trữ** filter opens the archived
view. Direct analysis and action history reads remain owner-scoped. Archived
products are read-only in the workspace and excluded from the active catalog,
store statistics and suggestion cards. Saved run totals and Admin run activity
remain historical.

Imports match active products only. Reimporting an archived SKU creates an active
product with a new application ID while the archive retains its original
history.

## Consequences

Apply migration 007 before deploying the new backend. Its transaction updates
the store statistics and current-analysis projection when archival changes.
Immutable history constraints remain in effect.

See [F002](../../specs/002-product-catalog/plan.md) and
[the data contract](../rules/data-contracts.md#store-owner-product-archive).
