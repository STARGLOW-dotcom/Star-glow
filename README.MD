# Star Glow — Beta v0.3

This repository's existing application is static HTML/CSS/JavaScript at repository root, not Vite. Existing local room device previews are preserved; network voice/video rooms are outside this beta.

## Build and verify

- Node 22+; run `npm ci --ignore-scripts`, `npm test`, and `npm run build`.
- `dist/` contains four public files. The pinned Supabase JS SDK uses the public publishable key; no service secret or private media is bundled.
- `python tests/browser_fixture.py` exercises Chromium using an intercepted SDK and authorized local MP4 originals (`STAR_GLOW_TEST_ASSETS`). Fixtures are not deployed. The Node/jsdom tests exercise the frontend and migration contracts.

## Beta preview

- Exact stable preview: https://star-glow-git-beta-v03-starglow.vercel.app/
- Only the `beta-v0.3` branch is in scope; the production Site URL remains unchanged.
- The exact beta preview is allowlisted for OAuth, verification and password recovery. Auth uses its own persistent PKCE storage key.
- Beta data is isolated in the existing private database schema. The owner-approved initial and follow-up migrations are applied; do not rerun them against the shared database. The old schema/access/gifting migrations are historical, not deployment scripts.
- The global temporary welcome bonus is disabled; existing production wallet balances are unchanged. Only explicitly allowed verified accounts enroll. A new eligible user receives 10 million Star and 10 million Gold Coins once. An explicitly authorized existing account can enroll without a second welcome award; its isolated beta wallet starts at zero. Invitations and email addresses are maintained privately, never in the repository.
- Daily reward: 50 Gold Coins, resetting at midnight Asia/Kolkata, checked on the server.
- Gifts: Nebula Burst (50,000 Star Coins) and Neon Phantom (100,000 Star Coins), with original private MP4 assets. Existing receiver reward tiers are retained (90% common, 9% medium, 1% very rare). Both sender and recipient receive whole-number Charms based on gift price and the approved currency rate; there is no automatic conversion of coin balances.
- All mutations use scoped RPCs. Wallet rows are locked in deterministic order; ledger and gift request uniqueness prevent duplicate effects. Private Storage policies reject unauthenticated/non-enrolled reads and user uploads, modifications or deletions. Enrolled accounts request 120-second signed playback URLs.

## Testing boundary

Backend integration tests were executed in the live database inside a rolled-back transaction with the owner-authorized test identities, exercising authenticated-role enrollment, welcome bonus, daily reward, both gifts, rewards, Charm scoring, recipient lookup, histories, ledger, idempotency, insufficient balance, and access checks. No test account or transaction was persisted. Browser/SDK fixture tests are not proof of real Google sign-in, email delivery, session restoration, or actual signed URL HTTP playback. These require the owner-controlled accounts and authorized preview access.
