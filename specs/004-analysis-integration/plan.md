# Implementation Plan: Model Serving and Application Integration

**Branch**: Current checkout retained; proposed `feature/analysis-integration` | **Date**: 2026-10-09 | **Spec**: [spec.md](spec.md)

**Input**: `specs/004-analysis-integration/spec.md`

## Summary

Serve a trusted frozen ML bundle and persist authenticated, store-scoped analysis snapshots and results.

Follow [research](research.md), [data model](data-model.md) and [interface contracts](contracts/interfaces.md). This is a documentation-only plan; package installation, runtime initialization and application changes are future tasks.

## November 24 implementation amendment

The user requested a pilot for importing product data and triggering real ML
inference. The service implementation lives in `ml/src/serving/`, the
integration and persistence in `backend/src/server/`, and the trigger in the
User analysis view. See [ADR 0012](../../docs/decisions/0012-live-model-a-pilot.md)
and the [Render walkthrough](../../docs/ml/trien-khai-ml-render.md).
The synchronous pilot reuses saved-result tables. Durable processing states,
cloud acceptance on the team's artifact and the original evaluation gates remain
open.

For Render Free cold starts, the backend allows up to 90 seconds for inference.
The Vercel proxy allows 165 seconds for the analysis call, including possible
backend startup, within a 180-second function duration. Other API requests keep
their 15-second proxy timeout. Unexpected upstream status codes are logged
without credentials or product data.

## Technical Context

**Language/Version**: TypeScript for web; Python >=3.11 for ML/service. Existing test attempt used Python3.12.4. Pin compatible Node LTS/library versions at setup.

**Primary Dependencies**: Next.js App Router; PostgreSQL/pg and Better Auth for web where relevant; existing sklearn/Pandas/NumPy/PyYAML and Python/FastAPI for ML serving. No dependency is added in this planning phase.

**Storage**: Neon PostgreSQL for application data; ignored local CSV/model artifacts for ML. Use immutable source/input/output versions and explicit store assignments.

**Testing**: Existing unittest suite; planned browser/route/transaction/contract checks and real human evaluation as applicable. Proposed web baseline: Vitest and Playwright; Python service baseline: unittest with FastAPI TestClient. No tests are created now.

**Target Platform**: Browser UI plus Node.js web server and Python service. Hosted deployment provider and durable queue are outside this MVP planning decision.

**Project Type**: Existing Python ML pipeline plus one full-stack Next.js app and model service.

**Performance Goals**: Prioritize measurable correctness and bounded handling; no unsupported latency/concurrency guarantee. F004 bounds the deployed pilot's inference wait as documented above, F002 bounds catalog pages at100; measure real workloads before setting SLOs.

**Constraints**: No application implementation in this request; preserve ML; server-side ownership; frozen evidence; no forecasts/causal guarantees or fabricated human results.

**Scale/Scope**: One Tiki source dataset; one store per User; 3 stories in F004; Admin scope is system-wide. Dependencies: F001, F002, F003.

## Constitution Check

| Gate | Before research | After design |
| --- | --- | --- |
| Evidence and snapshot limitations | PASS: bounded requirements | PASS: nullable basis and honest claims |
| Agreed architecture and ML reuse | PASS: existing boundaries inspected | PASS: no duplicated pipeline/rule engine |
| Contracts and data protection | PASS: shared contract loaded | PASS: explicit scoped DTOs and server-only secrets |
| Verification before task completion | PASS: no completion assumed | PASS: acceptance/test evidence required |
| Shared ownership and English documentation | PASS: current user names prevail | PASS: proposed owners, not assignments |

PASS here means design compliance, not executed runtime or model-quality verification.

## Project Structure

### Documentation (this feature)

- [spec.md](spec.md)
- [research.md](research.md)
- [data-model.md](data-model.md)
- [contracts/interfaces.md](contracts/interfaces.md)
- [quickstart.md](quickstart.md)
- [tasks.md](tasks.md)

### Source Code (repository root)

- `backend/app/main.py`
- `backend/app/services/inference.py`
- `backend/app/schemas/inference.py`
- `frontend/src/server/services/analysis.ts`
- `frontend/src/server/clients/model-service.ts`
- `frontend/db/migrations/003_analyses.sql`

**Structure Decision**: Use the existing frontend/ Next.js placement, backend/ Python service scaffold and reusable ml/src/ logic. These are proposed target paths; no source files are created by this plan. Existing deleted frontend .gitkeep files are preserved.

## Phase 0: Research Outcome

Decisions, rationale and source references are in [research.md](research.md); user-confirmed login/store scope is recorded in the planning ADR.

## Phase 1: Design Outcome

Logical entities, interfaces and [validation scenarios](quickstart.md) are defined. Early UI previews use current draft specs/contracts and labeled synthetic fixtures. Final contract review is required before real integration, and mock evidence remains separate from real database/model verification.

## Complexity Tracking

No constitution exception is requested. Specific missing evidence and implementation prerequisites are recorded in [tasks](tasks.md) and the [backlog](../../docs/PROJECT_BACKLOG.md).


## Revised Execution Order

Follow the [UI-first sequencing decision](../../docs/decisions/0003-ui-preview-first-task-order.md).
Task numbers follow the corrected local execution order; phase headings add no
implicit prerequisites. Framework setup and clearly labeled previews do not
wait for real auth/database/model readiness. Real integration checks remain required.
