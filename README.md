# Our Christmas Journey

A static potluck site (`site/`) backed by Supabase.

- `site/index.html` - the page. `site/backend.js` - all reads, writes and live updates. `site/config.js` - public project URL and key.
- `site/art/` - the artwork as picture files. Safari draws live SVG filters badly, so `tools/render-art.cjs` renders them from the page at commit 20dfa12.
- `supabase/migrations/` - tables, security rules and spam limits, all prefixed `xmas_`.
- `private/` - the address, starting data and host passcode. Never committed.
- `tests/security.mjs` - attacks the API directly to prove the rules hold.

Pushing to `main` publishes `site/` to GitHub Pages.
Apply SQL with `supabase db query --linked -f <file>`, not `db push`: the database is shared with another app that has its own migration history.
