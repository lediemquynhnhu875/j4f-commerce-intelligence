# 0018 Shared guest store

Accepted 2026-12-15. Supersedes the per-session copy in ADR 0017.

The team wants visitors to see one another's work while retaining a clean
presentation store. Guest sign-in selects one persistent demo identity per
GUEST_USER_ID. Every browser receives its own one-hour login. Public seller
tables and the original account remain separate from demo writes.

Migration 011 retains the 010 scoped views and separates lifetime from
membership. First login seeds the demo once under a transaction lock.
Subsequent logins reuse the copy without resynchronizing from the original.
Old private sessions must sign in again and expire under the previous cleanup
rules. Deleting a session removes its membership only.

Product, analysis and action writes change the demo revision transactionally.
Visible guest pages check it every ten seconds and on returning to the tab.
Editing delays refresh. Normal accounts do not poll. A manual reload also
reads the latest committed state. Two simultaneous edits can conflict.

Only use public sample data. Visitors can change, archive and export it.
Shared records and analysis history consume storage until deliberately reset.
The service has no automatic reset. Monitor usage and keep a clean template.
Deploy migrations before backend and frontend. No model change is required.
