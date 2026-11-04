# 14 · Open-source licences

**Status: ✅ No licence conflicts found** (scan of 1,668 installed packages, 4 Nov 2026).

| Licence | Packages |
|---|---|
| MIT | 1,389 |
| Apache-2.0 | 115 |
| ISC | 63 |
| BSD-3 / BSD-2 | 58 |
| BlueOak-1.0.0 | 10 |
| MIT or CC0, Unlicense, 0BSD | 11 |
| MPL-2.0 | 4 |
| FSL-1.1-MIT | 2 |
| LGPL-3.0 | 1 |
| Unknown | 6 |

Notes:
- **LGPL-3.0 `rpc-websockets`**: comes from Clerk's optional Solana wallet add-on; it is not in the app bundle we ship (checked against the web bundle map). OK.
- **MPL-2.0** (`lightningcss`, `axe-core`): build/test tools, used unmodified. OK.
- **FSL-1.1-MIT**: Sentry SDK parts; free to use in our app. OK.
- **Unknown**: our own workspace packages (`@zynalive/*`) plus `pause`, `thirty-two`, `text-encoding-utf-8` (MIT in their repositories; server-side or not shipped).
- No GPL/AGPL in the app.

Obligations: keep copyright notices (bundlers keep license comments). The in-app list is Settings → About → Open-source licences (`src/app/licences.tsx`); regenerate it with `npm run licences` after adding packages. Re-run the scan when adding packages: `python3 scripts/licence-scan.py`.
