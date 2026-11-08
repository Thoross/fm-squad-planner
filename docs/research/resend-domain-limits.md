# Resend's domain limits per plan and team

Research findings for the mail-sender part of ADR 0005 (domain layout,
`$FM_VAULT/Server Issues/server-half/issues/15-domain-layout.md`). Facts and
citations only. This file decides nothing and provisions nothing.

- **Researched:** 2026-11-08. Every page below was read on that date. Where a
  page carries its own publish or "Last update" date, that date is given too.
- **Sources:** `resend.com` only: pricing, docs, knowledge base, blog,
  changelog, Terms of Service and Acceptable Use Policy. No secondary
  write-ups.
- **Currency caveat:** the free tier's domain count changed on 2026-08-25, from
  one to three. Older pages and third-party write-ups that say "one domain on
  free" are stale. Every number below is **version-sensitive**: the Terms let
  Resend change free-tier limits "at any time and without notice".
- **Not verified by observation:** no team, domain or email was created. The
  Usage page in the dashboard, which shows domains used against domains
  allowed, would settle the counting questions below.

---

## Verdict

**Yes, it can be $0, and the only clean $0 route is the existing team.** Add
`mail.<domain>` to the Resend team that already holds the unrelated project's
domain. That makes 2 of the free plan's 3 domains. Adding `mail.staging.<domain>`
too makes 3 of 3, which is allowed and leaves no slot spare.

The decisive facts:

1. The free plan allows **3 verified domains per team** (changelog, 2026-08-25).
2. Each subdomain is **added individually and listed as a separate domain**. So
   `mail.<domain>` and `mail.staging.<domain>` take two slots. No page says this
   in one sentence. But the changelog announcing the third slot gives "separate
   sending subdomains" and "a staging domain" as uses for the extra slots.
3. A **second team on the same login is not free**, per Resend's own
   announcement. "Next, choose a paid transactional or marketing plan." Billing,
   API keys and usage are per team.
4. A **second account** (a second login) on its own free plan is the route the
   Acceptable Use Policy is aimed at. It forbids "creating or using an account or
   multiple accounts with the aim of circumventing any quotas or limits". The
   stated aim here would be to get more domain slots and a separate 100/day pool
   without paying. That is hard to describe as anything but circumventing a
   limit. **Not recommended.**
5. The cheapest paid way to get a separate team, or more domains, is **Pro at
   $20/month**. It gives 10 domains, 50,000 emails a month and no daily cap.

What the $0 route costs in coupling: everything that Resend scopes **per team**
is shared with the unrelated project. That covers the 100/day and 3,000/month
quota, the 10 requests/second rate limit, the suppression list, the bounce and
spam-rate thresholds that can pause sending, and the dashboard and its members.
Sender **reputation** stays separate, because that belongs to the domain and not
the team. **Account-level enforcement** does not stay separate. A bounce or spam
spike on either project can pause sending for both.

**Staging without a verified domain** works for development, not for real
sign-up flows. With no verified domain, Resend's shared `resend.dev` sender
sends only to the account owner's own address. Docs say nothing on whether that
sender may also reach the `@resend.dev` test addresses. The test addresses
simulate delivered, bounced, complained and suppressed outcomes. The content of
any sent email, including a verification link, can be read back through the API
for 30 days, but no human inbox ever receives it.

---

## 1. Domain counts on the free plan

### How many

- **3 verified domains on Free.** "Domains: up to 3 verified domains."
  ([knowledge-base/account-quotas-and-limits](https://resend.com/docs/knowledge-base/account-quotas-and-limits))
  The pricing table says Free: 3, Pro: 10, Scale: 1,000, Enterprise: "Set by
  contract"
  ([knowledge-base/what-is-resend-pricing](https://resend.com/docs/knowledge-base/what-is-resend-pricing),
  [pricing](https://resend.com/pricing)).
- **Per team.** "Every free team can now verify up to three domains, in any
  region, at no cost." "The new limit is live today for every free team."
  ([changelog/three-domains-on-the-free-tier](https://resend.com/changelog/three-domains-on-the-free-tier),
  published 2026-08-25, modified 2026-08-27)
- **It used to be one.** "Since our beginning, the free tier has included a
  single verified domain" (same changelog). Any source dated before
  2026-08-25 that says one domain is stale.

### Does a subdomain count as its own domain?

**In practice, yes. No page says so in one sentence.**

- "You must add each subdomain individually, and they will be displayed in the
  **Domains** Dashboard page as separate entries where you can manage and
  configure them independently."
  ([dashboard/domains/introduction](https://resend.com/docs/dashboard/domains/introduction))
- "You can add and verify multiple subdomains from the same root domain (e.g.,
  `newsletter.example.com` and `account.example.com`)" (same page).
- The changelog's reasons for the extra slots include "**Separate sending
  subdomains**: keep transactional email on one domain and marketing on
  another" and "**A real staging environment**: verify a staging domain". Both
  only make sense if each sending subdomain takes a slot.
- Nothing on any page reviewed suggests that a subdomain of an already-verified
  domain is free, inherits verification, or shares a slot with its parent.
  Verification is per entry, with its own DNS records.

So:

| Question | Answer | Basis |
| --- | --- | --- |
| Subdomain of an already-verified domain: separate domain? | Yes, a separate entry and a separate slot | Inferred from "separate entries" plus the changelog's examples. Not stated outright. |
| `mail.<domain>` and `mail.staging.<domain>`: one or two? | **Two** | Same basis. Each is added individually. Sharing a registrable domain earns no discount anywhere in the docs. |
| Does `<domain>` (apex) itself need verifying? | No | Resend sends from whichever domain entry is verified. Subdomain sending is the documented recommendation. |

**Silent:** an explicit statement of how the Usage page counts subdomains.

### Applied to this project

| Team state | Domains used | Fits Free? |
| --- | --- | --- |
| Existing team today | 1 (unrelated project) | Yes |
| + `mail.<domain>` | 2 | Yes |
| + `mail.staging.<domain>` | 3 | Yes, with **no slot spare** |

A related constraint: "A domain can only be active on one Resend team at a
time." Moving a domain between teams you control means deleting it from one
and re-adding it in the other
([dashboard/domains/manage-domains](https://resend.com/docs/dashboard/domains/manage-domains),
[dashboard/domains/claim](https://resend.com/docs/dashboard/domains/claim)).
So if the project later moves to its own paid team, it re-verifies its domains
there. "Email history and plans can't be moved from one team to another"
([guides/account/can-i-merge-accounts-or-teams](https://resend.com/docs/guides/account/can-i-merge-accounts-or-teams)).

---

## 2. Multiple teams and multiple accounts

### One login, many teams: yes

- "Resend allows multiple teams to be managed under a single email address.
  Each team is distinct, with its own API keys, billing, and usage."
  ([dashboard/settings/team](https://resend.com/docs/dashboard/settings/team))
- "You can create as many new teams as you need."
  ([blog/multiple-teams](https://resend.com/blog/multiple-teams), published
  2025-03-25, modified 2026-07-09)
- **Billing and plan are per team.** The same pages say so, and "Each team has
  one billing email address"
  ([dashboard/settings/billing](https://resend.com/docs/dashboard/settings/billing)).
  A separate team would separate billing, API keys, quotas and the
  suppression list from the unrelated project.

### Can an additional team be on Free? Per Resend's own words, no

- The blog's "Creating a new team" steps: "Get started by providing a distinct
  name for your new team. Next, **choose a paid transactional or marketing
  plan**." ([blog/multiple-teams](https://resend.com/blog/multiple-teams))
- **Conflict / silence:** the docs page on teams
  ([dashboard/settings/team](https://resend.com/docs/dashboard/settings/team))
  says nothing about which plan a new team may start on. The pricing page and
  the Terms do not mention teams at all. The blog was last modified on
  2026-07-09, before the 2026-08-25 free-tier change. That change speaks of
  "every free team" but does not say a new team can be free. **The only
  first-party statement says an extra team needs a paid plan.** Treat a second
  team as $20/month unless the dashboard shows otherwise.

### A second account (a separate login) on its own free plan

- Acceptable Use Policy, "Prohibited Account Usage": "Users are expressly
  forbidden from creating or using an account or multiple accounts with the aim
  of circumventing any quotas or limits imposed by our service."
  ([legal/acceptable-use](https://resend.com/legal/acceptable-use), last update
  2026-10-13)
- Terms of Service §6: Free Tier accounts "are subject to usage limits and
  feature restrictions as described on our pricing page". Resend may, without
  notice, "convert Free Tier accounts to paid Subscriptions if usage exceeds
  Free Tier limits". §13 and §22 let Resend terminate accounts at its
  discretion.
  ([legal/terms-of-service](https://resend.com/legal/terms-of-service), last
  update 2026-08-27)
- **Assessment, not a Resend statement:** the policy turns on *aim*. Opening a
  second free login for a separate legal entity or client is the use case
  Resend built multiple teams for, and it describes paid teams for it. Opening
  one so a single person gets 3 more domains and another 100/day for free is
  what the clause describes. The existing team has room for both of this
  project's domains, so no limit is being hit, and a second free account would
  buy isolation, not capacity. That makes its aim arguable, but nothing on
  Resend's pages blesses it, and the penalty is account termination.
  Not recommended.

---

## 3. Cheapest paid tier that adds domains

| Option | Price | Domains | Emails | Daily cap |
| --- | --- | --- | --- | --- |
| **Pro (transactional)** | **$20/month** | 10 | 50,000/month | None |
| Pro (transactional), larger | $35/month | 10 | 100,000/month | None |
| Scale | from $90/month | 1,000 | from 100,000/month | None |
| Domains add-on | +$20/month | +100 | unchanged | unchanged |

Sources: [pricing](https://resend.com/pricing),
[knowledge-base/what-is-resend-pricing](https://resend.com/docs/knowledge-base/what-is-resend-pricing),
[knowledge-base/how-to-add-more-domains](https://resend.com/docs/knowledge-base/how-to-add-more-domains).

- The domains add-on "is available on paid transactional plans" only, so it is
  not a way to add domains to Free.
- Overage on Pro is $0.90 per 1,000 emails, off until a team admin turns it on.
  Free has no overage: "Not available".
- Marketing plans are priced by contacts, and "Pro marketing" lists unlimited
  domains from $40/month. Irrelevant here: this project sends transactional mail
  only.

So the cheapest step up from $0 is **$20/month for Pro**, on either the existing
team or a new one. A new team needs a paid plan anyway (section 2), so Pro is
also the cheapest way to get a team of the project's own.

---

## 4. Free-tier caps and other limits that bear on tiny transactional volume

| Limit | Free | Scope | Source |
| --- | --- | --- | --- |
| Daily emails | 100/day, UTC calendar day, resets at 00:00 UTC, not rolling | Per team (see note) | [account-quotas-and-limits](https://resend.com/docs/knowledge-base/account-quotas-and-limits) |
| Monthly emails | 3,000/month | Per team | same |
| What counts | Sent **and received** (inbound) emails. Each `To`/`CC`/`BCC` recipient counts separately. Test emails to `resend.dev` count. | | same; [send-test-emails](https://resend.com/docs/dashboard/emails/send-test-emails) |
| API rate | 10 requests/second, no burst | "**per team**, not per API key or per domain" | [account-quotas-and-limits](https://resend.com/docs/knowledge-base/account-quotas-and-limits) |
| Bounce rate | must stay under 4% | "account" | same; [acceptable-use](https://resend.com/legal/acceptable-use) |
| Spam (complaint) rate | must stay under 0.08% | "account" | same |
| Data retention | 30 days: content, metadata, delivery events, logs, metrics | all non-Enterprise plans | [account-quotas-and-limits](https://resend.com/docs/knowledge-base/account-quotas-and-limits) |
| Inboxes | 3 | | same |
| Overage | not available on Free | | [what-is-resend-pricing](https://resend.com/docs/knowledge-base/what-is-resend-pricing) |

Notes:

- **"Account" versus "team" (terminology conflict).** The quota page says
  "Free accounts have the following" and "your account's email quota". The
  changelog says "Your team's quotas are shared automatically across all
  domains". The rate limit is explicitly per team. Read together, quotas are
  **per team and shared across every domain on it**. On the $0 route that means
  this project and the unrelated one draw from **one** 100/day pool.
- **What happens at the cap is silent.** The page does not say whether a send
  over 100/day is rejected (and with what code) or queued. Assume rejected.
  Transactional mail that is rejected is lost unless the sender retries the
  next UTC day.
- **The bounce and spam thresholds are the real risk at tiny volume.** At a few
  sends a day, a single bounce is a large percentage. The AUP says "If
  complaint or bounce rates go above these thresholds, your account may be shut
  down without warning". The quota page says "may result in a temporary pause
  in sending". **Conflict:** the AUP is harsher. Either way, the penalty falls
  on the whole team, so on the $0 route the unrelated project's mail is exposed
  to this one's bounces, and the other way round. Use the test addresses, never
  fake addresses, in tests: Resend says sending to fake addresses damages
  reputation.
- **The AUP's extra rules are for bulk sending.** "For any bulk sending" it
  requires a postal address and company name, a stated reason for contact, and
  an opt-out honoured "within 7 days". Verification, reset, deletion and export
  notices are one-to-one and solicited by the recipient, so these rules are not
  expected to apply. That holds only while the notices stay strictly
  transactional.
- **30-day retention** means Resend is not an audit log. If the project must
  prove a deletion notice was sent, it should store the webhook events itself,
  as the quota page suggests.

---

## 5. Test addresses and sandbox sending for staging

### What exists

- `delivered@resend.dev`, `bounced@resend.dev` (generates an SMTP
  `550 5.1.1` "Unknown User"), `complained@resend.dev`, `suppressed@resend.dev`.
  All but `suppressed@` accept `+label` (e.g. `delivered+signup@resend.dev`).
  "Test emails count against your account's sending quota."
  ([dashboard/emails/send-test-emails](https://resend.com/docs/dashboard/emails/send-test-emails))
- The shared sender `onboarding@resend.dev` works without a verified domain,
  but: "The `resend.dev` domain is only available for testing purposes and can
  only send emails to the email address associated with your Resend account."
  Anything else gets a 403, "You can only send testing emails to your own email
  address".
  ([knowledge-base/403-error-resend-dev-domain](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain))
- Resend can **receive** mail at a team-specific `<id>.resend.app` subdomain
  with no domain of your own. Received mail is readable through the Receiving
  API, including the HTML and text bodies
  ([dashboard/receiving/introduction](https://resend.com/docs/dashboard/receiving/introduction),
  [dashboard/receiving/get-email-content](https://resend.com/docs/dashboard/receiving/get-email-content)).
  Received emails count against the quota.
- A **sent** email's `html` and `text` can be fetched back with the Retrieve
  Email API
  ([api-reference/emails/retrieve-email](https://resend.com/docs/api-reference/emails/retrieve-email)),
  within the 30-day retention.

### What staging can and cannot exercise without a verified staging domain

| Staging needs to... | Possible? | How / why not |
| --- | --- | --- |
| Call the Resend API and get an id back | Yes, but only to the account owner's address | `onboarding@resend.dev` to the owner's address |
| Simulate delivered / bounced / complained / suppressed outcomes and webhooks | **Unclear without a verified domain** | The test addresses are documented, but no page says whether `onboarding@resend.dev` may send to them. The 403 rule ("only ... your own email address") would forbid it as worded. **Silent / possible conflict.** With *any* verified domain on the team as `from`, yes. |
| Deliver a verification link to a test user's real inbox | **No** | Any recipient other than the owner's address gets a 403 |
| Read a verification link back end to end (automated) | **Partly** | The link can be read back with Retrieve Email from a send that succeeded, or from `<id>.resend.app` through the Receiving API. Without a verified domain, the only send that succeeds goes to the owner's own inbox, so automated end-to-end tests with many test users need a verified sender. |
| Have the identity provider send staging auth mail through Resend | Depends on the provider | A provider that sends through Resend SMTP with a fixed `from` must use a verified domain. `resend.dev` would 403 for every user but the owner. |
| Exercise deliverability, DKIM/SPF/DMARC alignment, inbox placement | **No** | The mail never leaves Resend, or never comes from the project's own domain |

So the ADR 0005 wording, "Until a staging sender is verified, staging sends
only to Resend's test addresses", needs one correction. **Without any verified
domain it is not clear staging may send even to the test addresses.** Once
`mail.<domain>` is verified on the same team, staging *could* use it as the
`from` for test-address sends without verifying `mail.staging.<domain>`. That
couples staging to the production sender's reputation, though test-address
sends are designed not to damage reputation.

The cheapest end-to-end staging setup, still $0, is to verify
`mail.staging.<domain>` as the third free slot. Staging can then send to real
inboxes, to `<id>.resend.app`, and to the test addresses, and read links back
through the API.

---

## Open questions

- **Can a new team start on Free?** The only first-party statement (the blog)
  says a new team chooses a paid plan. The team docs say nothing, and the blog
  predates the 3-domain change. The dashboard's "create team" flow would settle
  it.
- **Exactly how the Usage page counts subdomains.** It is inferred, not
  stated, that each sending subdomain takes one of the 3 slots. Check the Usage
  page after adding `mail.<domain>`.
- **Whether `onboarding@resend.dev` may send to the `@resend.dev` test
  addresses**, or only to the owner's address. Docs are silent, and the 403
  wording suggests owner-only.
- **What a send over the 100/day cap returns** (error code, or queued).
- **Pause versus termination** for bounce or spam thresholds. The quota page
  says "temporary pause", the AUP says "may be shut down without warning".
- **Whether a dedicated second free account for one project counts as
  circumvention** under the AUP. Only Resend can say. The clause turns on
  "aim".

---

## Source index

All read 2026-11-08.

- https://resend.com/pricing
- https://resend.com/docs/knowledge-base/what-is-resend-pricing
- https://resend.com/docs/knowledge-base/account-quotas-and-limits
- https://resend.com/docs/knowledge-base/how-to-add-more-domains
- https://resend.com/docs/dashboard/domains/introduction
- https://resend.com/docs/dashboard/domains/manage-domains
- https://resend.com/docs/dashboard/domains/claim
- https://resend.com/docs/dashboard/settings/team
- https://resend.com/docs/dashboard/settings/billing
- https://resend.com/docs/guides/account/can-i-merge-accounts-or-teams
- https://resend.com/docs/dashboard/emails/send-test-emails
- https://resend.com/docs/knowledge-base/403-error-resend-dev-domain
- https://resend.com/docs/dashboard/receiving/introduction
- https://resend.com/docs/dashboard/receiving/get-email-content
- https://resend.com/docs/api-reference/emails/retrieve-email
- https://resend.com/changelog/three-domains-on-the-free-tier (published
  2026-08-25, modified 2026-08-27)
- https://resend.com/blog/multiple-teams (published 2025-03-25, modified
  2026-07-09)
- https://resend.com/legal/terms-of-service (last update 2026-08-27)
- https://resend.com/legal/acceptable-use (last update 2026-10-13)
