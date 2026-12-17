# Samagra ERP — Strict Execution & Safety Rules

1. **Inspect First (Read-Only):** Before editing any file, run read-only inspection (`git status --short`, `rg`, or reading exact target files) to verify existing patterns, API contracts, and working logic.
2. **Incremental & Surgical Edits Only:** Modify ONLY the exact files required for the current task. Never do sweeping refactors or simultaneous edits across unrelated modules.
3. **Protect Working Modules:** Never modify or break already-working flows (`auth`, `attendance`, `fees`, `students`, `front-desk`, `support`, `super-admin`, or database migrations) unless explicitly requested in the prompt.
4. **No Hardcoded/Mock Data:** Never introduce dummy data, hardcoded IDs/URLs/credentials, or dead/no-op UI controls. Keep all school/tenant/session/user data dynamic.
5. **Mandatory Verification Before Finishing:**
   - Backend (`backend/`): `npm run build` (or `npx tsc --noEmit`)
   - Web-Admin (`web-admin/`): `npx tsc --noEmit` + targeted ESLint on touched files
   - Mobile (`mobile/`): `flutter analyze --no-fatal-infos` on touched files + relevant `flutter test`
   - Always run `git status --short` and `git diff --check` before summarizing.
   