# Star Glow — Beta v0.3

The existing application is a static HTML/CSS/JavaScript project at repository root. It is not a Vite application in this repository. Existing room device previews are preserved; real rooms are outside this beta scope.

## Build and verify
- Node 22+; run `npm ci --ignore-scripts`, `npm test`, and `npm run build`.
- `dist/` contains only four public app files. The Supabase JS SDK is pinned to version 2.121.0 with the existing verified SRI hash; it uses a public publishable key, not a secret.
- Run `python tests/browser_fixture.py` with Playwright/Chromium and authorized local MP4 originals (STAR_GLOW_TEST_ASSETS). These tests intercept the network and do not call a live account or production database. Unit/integration fixture tests use jsdom; fixture data is never bundled.

## Deployment and backend
- Preview alias: https://star-glow-git-beta-v03-starglow.vercel.app/
- Only the beta-v0.3 branch is in scope.
- `supabase/beta-v03-proposed.sql` is a **review-only, unapplied** migration. It creates isolated beta accounts, wallet, ledger, catalog, daily claims, gift transactions and private Storage RLS. It is inactive by default; the selected daily reset is midnight Asia/Kolkata.
- Do not apply until the project owner explicitly approves shared database changes. The production welcome settings currently award both 10M amounts to every newly verified account. Before enabling Beta v0.3, explicitly approve disabling the global temporary bonus, authorize new verified test accounts privately, then activate beta. Existing balances are not touched.
- The old schema.sql, access.sql and gifting.sql predate current live schema and are retained for history. Do not run them against the shared project.
- New signup and Google sign-in are intentionally locked until the server reports the isolated economy is enabled. Existing verified email login uses the existing Auth project. Google, registration, and recovery are also guarded by the branch-local redirectVerified flag (false until the exact beta callback is confirmed allowed). After approval and verified allowlisting, enable that flag in a beta-only commit. No shared Auth settings or Site URL have been changed. The exact stable preview origin is used for OAuth, verification, and recovery; it must be present in Supabase's redirect allowlist before those flows can be verified.
- No automatic Charm conversions: the existing gift function doesn't alter Charm balances. The stored rates remain 5 Star / 500 Gold.
- Daily and gift mutations are server-only; duplicate gifts use request IDs, and new recipients and sender access are verified on the server.
- Actual private gift videos remain in the existing bucket. Short-lived signed URLs are requested only by enrolled beta accounts. No assets are distributed in this repository.

## Testing boundary
Local tests verify frontend behavior with a deterministic SDK fixture, not live transactions. Actual auth, database, reward, authorization and signed-storage tests are blocked until shared backend activation and authorized account enrollment. Never use production accounts for beta transactions.
