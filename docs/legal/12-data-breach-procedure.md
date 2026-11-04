# 12 · Data breach procedure

**Status: ✅ Procedure ready; name the people.**

**Breach** = personal data lost, stolen, changed or seen by someone who shouldn't (including a leaked key or a misconfigured rule).

1. **Contain (first hour):** revoke or rotate leaked keys (Supabase, Clerk, Stripe, LiveKit, Upstash), block the account or IP, take the faulty function offline or fix the rule.
2. **Assess (first 24 h):** what data, how many people, which countries, is it still happening? Use Supabase/Edge logs, `audit_logs`, provider dashboards. Record everything in an incident note.
3. **Notify:**
   - **Authorities:** if GDPR applies and there is a risk to people, the EU supervisory authority **within 72 hours** of becoming aware. In Pakistan, report cybercrime to the FIA and follow any PDPA duties once in force.
   - **Users:** without undue delay when the risk is high (passwords, IDs, payments, private messages): what happened, what we did, what they should do.
   - **Stores/partners:** Stripe and the app stores if payment data is involved.
4. **Fix and learn:** root cause, a test that would have caught it, update this file and SECURITY.md.

Contacts (owner to fill in): incident lead ______, backup ______, lawyer ______, support email for user notices: the address in the privacy policy.
