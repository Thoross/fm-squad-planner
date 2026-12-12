# Serving the Cloud Run API on a custom hostname at $0

Research findings for ADR 0005 (one dedicated domain: client on the apex, API on
`api.<domain>`, staging API on `api.staging.<domain>`). This file records facts
and citations only and decides nothing. The question is whether any route puts a
Cloud Run service (ADR 0004, region `us-west1`) on `api.<domain>` for $0 a month at
single-user scale, *and* is fit for production. If no route is both, the API stays
on its `run.app` host, which is cross-site from the client, and a same-site cookie
session is ruled out.

- **Researched:** 2026-11-08. Every page below was read on that date. Where a page
  carries its own "Last updated" line, that date is given too.
- **Sources:** `docs.cloud.google.com` and `cloud.google.com` (Cloud Run docs, Cloud
  Load Balancing pricing), `firebase.google.com` (Hosting docs and pricing), and
  `developers.cloudflare.com` (Rules, Workers, DNS). Primary sources only.
- **Currency caveat:** Google's per-region price tables render through JavaScript.
  The figures quoted are the page's US / `us-central1` defaults. Where a figure may
  differ in `us-west1`, this is flagged.
- **Not verified by observation:** no domain, mapping, load balancer, Firebase site
  or Worker was created. Items marked **unverified** say which observation would
  settle them.

---

## Verdict

| Route | $0 at this scale? | Production-fit? | Browser-visible host | Cookie implications |
|---|---|---|---|---|
| 1. Cloud Run domain mapping | **Yes.** No charge is documented. | **No.** Preview, and Google says "not production-ready" because of latency. | `api.<domain>` | None. Cloud Run sees the request directly, so `__Host-` works. |
| 2a. Global external Application Load Balancer + serverless NEG | **No.** About **$18.25/month** floor for the forwarding rule, plus $0.008/GiB processed. | Yes. This is Google's recommended route. | `api.<domain>` | None. `__Host-` works. |
| 2b. Regional external Application Load Balancer | **No.** It uses the same forwarding-rule pricing table, so the floor is the same. | Yes | `api.<domain>` | None |
| 3. Firebase Hosting rewrite to Cloud Run | **Yes**, within 10 GB/month of transfer per project. Needs the Blaze plan, which Cloud Run already needs. | Yes (GA). There is a 60 s request timeout, and Hosting is not covered by the Google Cloud ToS. | `api.<domain>` | **Big limit:** Hosting strips every request cookie except one named `__session`. That rules out a `__Host-` session cookie name. |
| 4a. Cloudflare proxy (orange-cloud CNAME → `run.app`) | Yes on Free, but it **does not work**. | — | — | The `Host` header override that would make it work is **Enterprise-only**. |
| 4b. Cloudflare Worker on `api.<domain>` that `fetch()`es `run.app` | **Yes.** 100,000 requests/day with a hard cap (error 1027, not a bill). | Plausibly. Workers is GA, but this adds a second vendor and a second hop, and the whole domain's DNS must move to Cloudflare. | `api.<domain>` | The Worker forwards whatever code says to forward, so `__Host-` works. The browser judges the prefix against `api.<domain>`. |

**Some routes are both $0 and production-fit: route 3 and route 4b.** So a same-site
cookie session is **not ruled out by hosting cost**. Each route that passes has a
cost of its own:

- **Firebase Hosting (route 3)** keeps everything on Google, but it forces the
  session cookie to be named `__session`. That means giving up the `__Host-` prefix
  ADR 0005 calls for against staging→production cookie tossing. A cookie named
  `__session` can be tossed: a staging page can set `__session` with
  `Domain=<domain>`, and production will receive it. The `__Host-` name is what
  stops that, and Hosting will not forward a cookie with that name.
- **A Cloudflare Worker (route 4b)** keeps `__Host-` intact. In exchange, the
  domain's authoritative DNS moves to Cloudflare (CNAME/partial setup is
  Business-plan-only), and a third vendor sits on the request path.

Domain mapping (route 1) is $0 and simplest, and `us-west1` is a supported region.
But Google's own page calls it not production-ready. The only reason it gives is
latency, which its known-issues page says is "more pronounced" in `asia-northeast1`
and `us-east4`, not in `us-west1`. Whether that latency is real for `us-west1` is
**unverified by measurement**.

---

## 1. Cloud Run domain mappings

**Launch stage: Preview, and explicitly not for production.** Verbatim:

> "Cloud Run domain mappings are in the preview launch stage. Due to latency
> issues, they are not production-ready and are not supported at General
> Availability. At the moment, this option is not recommended for production
> services."

The page lists three options: "Use a global external Application Load Balancer
(Recommended)", "Use Cloud Run domain mapping (Limited availability and Preview)",
and "Use Firebase Hosting".
Source: [Map custom domains](https://docs.cloud.google.com/run/docs/mapping-custom-domains)
(Cloud Run, last updated 2026-10-30).

**Regions: `us-west1` is supported.** "Domain mapping is available in the following
regions": `asia-east1`, `asia-northeast1`, `asia-southeast1`, `europe-north1`,
`europe-west1`, `europe-west4`, `us-central1`, `us-east1`, `us-east4`, `us-west1`.
Same source.

**The latency caveat, as documented.** "Requests to Cloud Run services using custom
domains might have a very high latency from some locations. This issue is more
pronounced for Cloud Run services in `asia-northeast1` and `us-east4`." For better
performance, the page suggests a load balancer with a serverless NEG instead.
A second known issue: "You can only map custom domains for Cloud Run services that
have a default URL." So the `run.app` URL cannot be disabled while a mapping
serves traffic.
Source: [Cloud Run known issues](https://docs.cloud.google.com/run/docs/issues)
(last updated 2026-10-30).

**TLS.** "A Google-managed certificate for HTTPS connections is automatically issued
and renewed when you map a service to a custom domain. Provisioning the SSL
certificate usually takes about 15 minutes but can take up to 24 hours." Further
limits: you cannot upload your own certificate, you cannot use wildcard
certificates, "You cannot disable TLS 1.0 and 1.1", mappings are "limited to 64
characters", and you can map only to `/`, not to a path.
Source: [Map custom domains](https://docs.cloud.google.com/run/docs/mapping-custom-domains).

**DNS and ownership.** Cloud Run generates the records to add. You can view them in
the console or with `gcloud beta run domain-mappings describe --domain DOMAIN`. Their
type is "`A`, or `AAAA`, or `CNAME`". The page does not state which type a subdomain
gets. **Unverified:** the expectation is a single `CNAME` for `api.<domain>`; creating
a mapping would show the actual records. Ownership must be verified through Search
Console first: "If you want to map `subdomain.example.com` … you must verify
ownership of `example.com`." The page also warns: "When a user verifies a domain,
that domain is only verified to that user's account," and "A verified domain owner
can override existing domain mappings from other projects after confirmation."
Same source.

**Cost.** Neither the mapping page nor the
[Cloud Run pricing page](https://cloud.google.com/run/pricing) lists any charge for
a domain mapping. Requests through a mapping are ordinary Cloud Run requests. **$0 by
the absence of a listed price**, not by a statement that it is free.

**Cookie implications.** None. There is no intermediary between the browser and
Cloud Run's front end, so request cookies and `Set-Cookie` pass through unmodified.
A `__Host-` cookie set on `api.<domain>` behaves normally.

**Verdict: $0, not production-fit (by Google's own label).**

## 2. External Application Load Balancer with a serverless NEG

**Global external ALB: the floor is the forwarding rule, about $18.25/month.**
The global forwarding-rule table reads: "First 5 forwarding rules $0.025 / 1 hour;
Per additional forwarding rule $0.01 / 1 hour". The page's own example: "if you
create one forwarding rule, you are charged $0.025/hour". At 730 hours a month, that
is **$18.25/month** for a load balancer carrying no traffic. Data processing is extra
on top: "Inbound data processed by load balancer $0.008 / 1 gibibyte; Outbound data
processed by load balancer $0.008 / 1 gibibyte". The rules are also charged "per
project": "if you use one global forwarding and one regional forwarding rule in two
separate projects (four rules total), you are charged $0.10/hour". So a separate
staging project with its own load balancer doubles the floor to about **$36.50/month**.
With serverless NEGs, "existing load balancer charges will apply in addition to the
serverless compute charges", though "you will not be charged for serverless outbound
data transfer."
Source: [Cloud Load Balancing pricing](https://cloud.google.com/load-balancing/pricing).

**The static IP is not an extra charge, but it does not help.** "You are not charged
for static external IP addresses that are assigned to forwarding rules."
Source: [Network pricing](https://cloud.google.com/vpc/network-pricing). The
forwarding-rule charge still applies.

**Regional external ALB: no cheaper.** The pricing page groups "Global, classic, and
regional external Application Load Balancers" under the same "Load balancing and
forwarding rules" tables. It promotes the regional variant only for lower
*outbound-transfer* charges ("uses only the Standard Network Tier which has lower
outbound data transfer charges"), not for a lower hourly floor. The serverless-NEG
paragraph names "global, regional, or classic" as equally charged. **Flag:** the
per-region forwarding-rule table is rendered by JavaScript and was read at its
`us-central1` default. The `us-west1` hourly figure is **unverified** but is not
expected to be lower. The minimum three-proxy-instance charge described on that page
applies to *internal* Application Load Balancers, not to the external ones.
Same source.

**Free Tier.** The Google Cloud Free Tier allowances recorded in
`gcp-and-neon-cost-verification.md` include no load-balancer or forwarding-rule
allowance.

**Cookie implications.** None. The load balancer passes cookies and `Set-Cookie`
through. `__Host-` works.

**Verdict: production-fit (Google's recommended option), not $0. A load balancer
breaks the $0 constraint by about $18/month per project before any traffic.**

## 3. Firebase Hosting rewrites to Cloud Run

**Plan: needs Blaze, but that adds no cost here.** "You need a Cloud Billing account
associated with your Firebase project to use or try out Cloud Run. If your Firebase
project is on the Spark pricing plan, and you associate your Firebase project with
a Cloud Billing account, then your Firebase project is automatically upgraded to
the Blaze pricing plan."
Source: [Serve dynamic content and host microservices with Cloud Run](https://firebase.google.com/docs/hosting/cloud-run)
(Firebase, last updated 2026-11-05). The pricing page shows Cloud Run as "Not
applicable" under Spark.
Source: [Firebase pricing](https://firebase.google.com/pricing).
Cloud Run already needs a billing account (ADR 0004), so Spark-versus-Blaze makes no
practical difference. Blaze keeps the no-cost quotas, but it has **no hard cap**:
usage over the quota is billed, not suspended.

**Free allowance: 10 GB/month transfer and 10 GB storage, per project.** "Storage for
your Hosting content is at no cost up to 10 GB." "Data transfer from the CDN to your
end users is at no cost up to 10 GB/month." Above that on Blaze: $0.026/GB storage
and $0.15/GB transfer. "Your Hosting quota is project-level, not site-level or
channel-level."
Source: [Hosting usage, quotas, and pricing](https://firebase.google.com/docs/hosting/usage-quotas-pricing)
(last updated 2026-11-05).
**Discrepancy:** the [pricing page](https://firebase.google.com/pricing) states the
transfer allowance as "360 MB/day" rather than 10 GB/month. That page also says "No-cost
usage on Blaze plan is calculated daily" and "No-cost usage quotas apply at the
project-level". Either way, a single-user JSON API will not approach it. **The
allowance is per project, not per billing account.** So a staging project and a
production project each get their own, unlike Cloud Run's free tier, which is
aggregated per billing account.

**Region: `us-west1` is supported, and recommended for co-location.** "Rewrites to
Cloud Run from Hosting are supported in the following regions" includes `us-west1`.
"For the best performance, colocate your Cloud Run service with Hosting using the
following regions: `us-west1`, `us-central1`, `us-east1`, `europe-west1`,
`asia-east1`." The rewrite's `region` field defaults to `us-central1` if omitted, so
it must be set explicitly. Supported methods: "`GET`, `POST`, `HEAD`, `PUT`,
`DELETE`, `PATCH`, and `OPTIONS`". The optional `pinTag` "relies on Cloud Run tags,
which have a limit of 1000 tags per service".
Source: [Configure Hosting behavior](https://firebase.google.com/docs/hosting/full-config)
(last updated 2026-11-05).

**Timeout: 60 seconds, and a cold start counts against it.** "Firebase Hosting is
subject to a 60-second request timeout." Over that, Hosting returns HTTP 504.
Source: [Hosting with Cloud Run](https://firebase.google.com/docs/hosting/cloud-run).
A Node container's cold start plus a Neon resume (both sub-second-to-seconds, per
ADR 0004) is far inside 60 s. No official added-latency figure for the extra hop is
published. **Unverified by measurement.**

**Cookies: everything except `__session` is stripped.** Verbatim:

> "When using Firebase Hosting together with Cloud Functions or Cloud Run, cookies
> are generally stripped from incoming requests. … Only the specially-named
> `__session` cookie is permitted to pass through to the execution of your app.
> When present, the `__session` cookie is automatically made a part of the cache
> key".

**Caching of dynamic responses: off by default.** "requests that are handled by
backend code do *not* cache on the CDN by default." "By default, Firebase Hosting
sets `Cache-Control` to `private` for dynamic content." "Hosting adds `Cookie` and
`Authorization` to the `Vary` header by default when a request is made for dynamic
content." So authenticated responses are not shared through the CDN unless the API
opts in with `public`. The `Authorization` Vary implies the header reaches Cloud Run,
so a bearer-token flow still works.
Source: [Manage cache behavior](https://firebase.google.com/docs/hosting/manage-cache)
(last updated 2026-11-05). That page does not mention `Set-Cookie` on responses.
Whether Hosting passes it to the browser unchanged is **unverified**. It is widely
relied on for `__session`, but no primary page states it.

**Custom domain DNS.** Hosting uses **A records** (Quick Setup example:
`199.36.158.100`), plus a TXT ownership record that "Firebase Hosting requires that
you keep … continually present". Hosting will not issue a certificate until other A,
AAAA or CNAME records for the name are removed. The certificate is provisioned
"within 24 hours after you point your DNS A records". Limits: "Each custom domain
can only be connected to one Hosting site". "Each custom domain is limited to having
20 subdomains per apex domain, due to SSL certificate minting limits." If CAA records
exist, they must allow `letsencrypt.org` and `pki.goog`.
Source: [Connect a custom domain](https://firebase.google.com/docs/hosting/custom-domain)
(last updated 2026-11-05).

**Terms.** "Firebase Hosting is not covered by Google Cloud Terms of Service. See
Terms of Service for Firebase Services."
Source: [Map custom domains](https://docs.cloud.google.com/run/docs/mapping-custom-domains).

**Cookie implications for ADR 0005.** The browser sees `api.<domain>`, so the
session is same-site with the apex client and `SameSite=Lax` works. But the only
cookie the API can ever read is one named `__session`. A cookie named
`__Host-session` (or any `__Host-` name) is stripped before it reaches Cloud Run.
The `__session` cookie can still carry `Secure`, `Path=/` and no `Domain` attribute,
so it is *set* host-only. What the name prefix adds, and what is lost, is the
browser's guarantee that no other host can set a cookie of that name. Under the ADR
0005 layout, a page on `staging.<domain>` could set `__session` with
`Domain=<domain>`, and the browser would send it to `api.<domain>`.

**Verdict: $0 and production-fit, but incompatible with the `__Host-` prefix ADR
0005 requires.**

## 4. Other free fronting: Cloudflare

**4a. A plain proxied CNAME to `run.app` does not work on any non-Enterprise plan.**
A Cloud Run service is reached by its own hostname. A proxied
`api.<domain> CNAME <service>.run.app` would arrive with `Host: api.<domain>`.
Cloudflare's way to fix that is an Origin Rule `Host` header override, and its plan
table reads:

| | Free | Pro | Business | Enterprise |
|---|---|---|---|---|
| Override Host header | No | No | No | Yes |
| Override SNI | No | No | No | Yes |
| Override DNS records | No | No | No | Yes |

Source: [Origin Rules](https://developers.cloudflare.com/rules/origin-rules/) (page
modified 2026-08-14), and
[Origin Rules settings](https://developers.cloudflare.com/rules/origin-rules/features/)
(modified 2026-05-05). Cloudflare describes the use case directly: "when your
content is hosted on a third-party server that only accepts `Host` headers with
their own server names."
**Unverified on Google's side:** no Cloud Run page states that a mismatched `Host`
is rejected. The behaviour (Google's front end routes by hostname, so an unmapped
host gets a 404) is the working assumption in this repo and in Cloudflare's framing,
not a quoted Google fact. The observation that would settle it is
`curl -H 'Host: api.example.com' https://<service>.run.app/`.

**4b. A Worker on a Custom Domain that `fetch()`es `run.app` works on the Free plan.**
- Inside a Worker, `fetch("https://<service>.run.app/…")` sends that URL's host.
  Cloudflare: "it is not possible to set the `Host` header to specify a host outside
  of your zone unless the request is actually being sent to that host". The `host`
  header is among those a Worker cannot set by hand. Here the request *is* sent to
  `run.app`, so Cloud Run sees its own name.
  Source: [Request](https://developers.cloudflare.com/workers/runtime-apis/request/).
- The Worker is attached at `api.<domain>` as a Custom Domain. "Cloudflare will
  create DNS records and issue necessary certificates on your behalf." It requires
  "An active Cloudflare zone", and "You cannot create a Custom Domain on a hostname
  with an existing CNAME DNS record or on a zone you do not own."
  Source: [Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
  (last updated 2026-09-29).
- An active zone on the Free plan means **full setup**: Cloudflare becomes the
  authoritative nameserver for `<domain>`. "A CNAME setup (partial) is only
  available to customers on a Business or Enterprise plan."
  Source: [CNAME setup (Partial)](https://developers.cloudflare.com/dns/zone-setups/partial-setup/)
  (modified 2026-10-15). The apex client's records would then be held in Cloudflare
  DNS, which can be set to "DNS only" for the client host.
- Free limits: "100,000 requests/day", "10 ms" CPU per request, and "Waiting on
  network requests (such as `fetch()` calls …) does **not** count toward CPU time."
  "There is no hard limit on duration for HTTP-triggered Workers." Over the daily
  limit, "Cloudflare returns **Error 1027**". That is a hard stop, not a bill.
  Subrequests: 50 per request on Free, and "Cloudflare does not bill for
  subrequests".
  Sources: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
  [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/).

**Cookie implications.** The browser talks only to `api.<domain>`. The Worker can
forward the `Cookie` request header and the `Set-Cookie` response headers unchanged.
`__Host-` is judged by the browser against the host it sees (`api.<domain>`), not
against `run.app`, so a `__Host-` session cookie works. The Worker must not rewrite
`Domain` attributes (`__Host-` forbids one anyway). It must also not follow redirects
automatically. Cloudflare warns that with redirect mode `follow`, "all headers will
be forwarded to the redirect destination … This includes sensitive headers like
`Cookie`, `Authorization`" (same Request page). Behind the Worker, Cloud Run sees
the request as coming from Cloudflare's network, so the client IP arrives only in
forwarded headers.

**Other points.**
- The `run.app` URL stays publicly reachable, as it does with every route here except
  a load balancer with restricted ingress.
- Cloudflare itself caches nothing for a Worker-originated `fetch` unless told to.
  Response caching was not studied further.

**Verdict: $0 and plausibly production-fit (Workers is GA). The cost is moving the
domain's authoritative DNS to Cloudflare and adding a vendor on the request path.
Fully compatible with `__Host-`.**

**Not a route: Cloud Run custom URLs.** Cloud Run now offers
`https://CUSTOM_SUBDOMAIN.cloud.run` (Preview). That is a Google-owned registrable
domain, not `<domain>`, so it is cross-site from the client exactly as `run.app` is.
Source: [Create custom URLs](https://docs.cloud.google.com/run/docs/custom-urls)
(last updated 2026-10-30).

---

## Facts bearing on cold starts and the `__Host-` prefix

- **Cold starts.** None of the four routes changes Cloud Run's own cold start. With
  domain mapping and load balancers, there is no extra hop beyond Google's front end.
  Firebase Hosting caps the whole request, cold start included, at 60 s. A Cloudflare
  Worker has no wall-clock limit on an HTTP request, and its time spent waiting on
  `fetch()` does not count toward the 10 ms CPU budget, so a slow cold start does not
  hit a Worker limit.
- **`__Host-` through a proxy.** The prefix is evaluated by the browser against the
  browser-visible host. Any route that keeps `api.<domain>` in the address the
  browser fetches *and* passes the cookie through intact keeps `__Host-` working.
  That covers domain mapping, both load balancers, and a Worker. Firebase Hosting
  fails only because it strips the cookie by name, not because of the host.

## Open questions

1. **Is domain-mapping latency real in `us-west1`?** Google names `asia-northeast1`
   and `us-east4` as worst. Measuring time-to-first-byte via a mapping against
   `run.app` from the author's location would show whether "not production-ready" is
   a practical problem or only a support-status problem.
2. **Does Cloud Run reject a mismatched `Host`?** It was assumed but not quoted from
   Google. The `curl -H 'Host: …'` test in §4a would settle it. It matters only for
   ruling out 4a, which fails on the Enterprise gate regardless.
3. **Does Firebase Hosting pass `Set-Cookie` back unchanged** on a `Cache-Control:
   private` response? No primary page states it.
4. **Is a `__session` cookie acceptable under ADR 0005** if staging cannot toss it?
   Two examples: staging on a different registrable domain, or the server rejecting
   a duplicated `__session`. That is a decision for the session-model ticket, not a
   research fact.
5. **Is moving DNS to Cloudflare acceptable** given where the apex client is hosted?
   This was not studied. It depends on the client host's apex-record requirements.
