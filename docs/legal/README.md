# Legal and privacy compliance

Prepared 4 November 2026 from the code, database and providers in this repo. **These are working documents, not legal advice.** A lawyer qualified in Pakistan (and in the EU if you serve EU users) should review them before launch. Status: ✅ in place · ⚠️ partly / needs the owner · ❌ missing.

| # | Topic | Status | Owner action |
|---|---|---|---|
| 01 | [Privacy policy](01-privacy-policy.md) | ✅ | Fill in the legal entity and address |
| 02 | [Terms & conditions](02-terms-and-conditions.md) | ✅ | Lawyer review |
| 03 | [GDPR](03-gdpr.md) | ⚠️ | Decide which countries you serve (data download now built) |
| 04 | [Cookie consent](04-cookie-consent.md) | ✅ | Set PostHog/Sentry retention |
| 05 | [Legal basis](05-legal-basis.md) | ✅ | — |
| 06 | [Marketing consent](06-marketing-consent.md) | ✅ | Ask before any promo campaign |
| 07 | [Data deletion](07-data-deletion.md) | ✅ (fix waiting to go live) | Approve the migration in Supabase |
| 08 | [Data retention](08-data-retention.md) | ⚠️ | Add purge jobs; set provider retention |
| 09 | [Data processing agreements](09-data-processing-agreements.md) | ❌ | Accept each provider's DPA |
| 10 | [Third-party disclosure](10-third-party-disclosure.md) | ✅ | — |
| 11 | [Data security](11-data-security.md) | ⚠️ | Supabase Pro backups; Clerk production |
| 12 | [Data breach procedure](12-data-breach-procedure.md) | ✅ | Name a contact person |
| 13 | [Intellectual property](13-intellectual-property.md) | ✅ (licence fixed) | Register the trademark |
| 14 | [Open-source licences](14-open-source-licences.md) | ✅ | In-app page built; run `npm run licences` after adding packages |
| 15 | [Payments & subscriptions](15-payments-subscriptions.md) | ✅ (store gap fixed) | Store subscriptions for SVIP |
