# Release notes

Notes that shipped with individual updates. They were kept at the repository
root as `README_*.md` / `README_*.txt` until 2026-12-02 and moved here
unchanged. They describe a past update and may be superseded; check
[CURRENT_STATE.md](../CURRENT_STATE.md) for the current behaviour.

| Note | Topic |
| --- | --- |
| [catalog-pagination.md](catalog-pagination.md) | Server-side pagination for the product catalog |
| [workspace-pagination.md](workspace-pagination.md) | Pagination across the User workspace pages |
| [ml-import.md](ml-import.md) | Offline import of real ML results |
| [demo-stores-plan.md](demo-stores-plan.md) | Planning the two demo stores |
| [gentlemen-import.md](gentlemen-import.md) | Gentlemen → store2 import and two-way check |
| [three-store-check.md](three-store-check.md) | Checking the three demo accounts |

`patches/` holds the instructions that came with patch archives (`all-shops`,
`demo-assets`, `populated-stores`, `provenance`, `seller-stores`, `transfer`).
Their "extract into project root" steps refer to those archives, not to this
folder; commands inside run from `backend/`.
