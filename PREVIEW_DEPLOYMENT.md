# Forever Queen preview deployment

The preview is isolated on `feature/admin-rsvp-interfaces`. It is not the production site.

## Create the preview service

1. Sign in to Render and choose **New → Blueprint**.
2. Connect `omoregiejustice38-ops/Birthday-`.
3. Select branch `feature/admin-rsvp-interfaces` and use the repository's `render.yaml`.
4. Add the environment values requested by the Blueprint:
   - `SUPABASE_URL`: the Forever Queen Supabase project URL.
   - `SUPABASE_PUBLISHABLE_KEY`: its publishable key.
   - `SUPABASE_SECRET_KEY`: the server-only secret key; never use this in a browser variable.
   - `VITE_SUPABASE_URL`: same project URL, used by the admin sign-in client.
   - `VITE_SUPABASE_PUBLISHABLE_KEY`: same publishable key, safe for the browser.
   - `PREVIEW_ACCESS_KEY`: generate a long unique password. The preview uses HTTP Basic Auth with username `preview`.
5. Deploy the Blueprint. Render supplies the preview URL and automatically redeploys commits pushed to the feature branch.

The preview uses the existing Forever Queen Supabase database, so RSVP tests against real data should only be run with deliberately created test invitations and seats. Do not expose the preview URL or access password publicly.

## Admin account prerequisite

Create the administrator in Supabase Authentication, then associate that Auth user ID with an active row in `public.admin_users`. The app intentionally has no public admin-signup flow. The backend verifies both the Auth JWT and the active `admin_users` row before returning admin data.
