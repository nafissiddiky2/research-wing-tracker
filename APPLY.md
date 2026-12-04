# How to apply this update

1. Back up your database and code (commit to git).
2. Supabase SQL editor: run `supabase/migrations/002_fields_tasks_review.sql` once, after your existing schema.
3. Copy the other files into your app, over the file of the same role. Paths follow your tsconfig (`@/*` -> `./*`);
   if your code lives under `src/`, put them there.
   - Replace: lib/types.ts, components/dashboard/member-dashboard.tsx, components/exec/approval-queue.tsx,
     components/exec/wing-overview.tsx, app/page.tsx (the sign-up/sign-in page), app/dashboard/page.tsx
   - New: components/fields/field-select.tsx, components/tasks/principal-tasks.tsx,
     components/tasks/assigned-tasks.tsx, components/exec/member-manager.tsx
   - app/dashboard/page.tsx was written fresh (your old one could not be read). Compare it with yours
     and carry over anything extra. If your sign-up page is at another path, put app/page.tsx there.
4. Run `npm run build`.
5. Sign in as a Research Executive -> Members tab -> set each of the five principals' role and field.
   Existing users without a field are asked to choose one at next sign-in.
