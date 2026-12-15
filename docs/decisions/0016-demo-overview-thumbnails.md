# 0016 Demo store overview thumbnails

Date 2026-12-15 (Asia/Saigon). Owner is the requesting contributor, assisted
by Codex. Reviewers are Mai for backend and Huy for frontend.

## Context

Older marketplace listings often lack a thumbnail, or the saved URL no longer works.

## Decision

The designated demo store prioritizes products with a thumbnail among current
analyses with open work. The same overview read includes up to eight alternates.
The browser uses these only after a visible image fails. The panel indicates
the photo preference and keeps up to eight rows, with placeholders if needed.

## Consequences

Demo visitors and its owner can see different items from a strict top eight by
score. Analysis scores, metrics, suggestions and other stores are unchanged.
The server never retrieves remote images while building the overview.
