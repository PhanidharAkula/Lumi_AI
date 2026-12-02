# Sending a Lumi email to everyone, with its design

Pasting an HTML email into Outlook loses most of its design, and Gmail then
shows the plain-text copy (what happened on 2 Dec 2026). An email service
sends the file exactly as it is. These steps use **Brevo**: its free plan
sends 300 emails a day, plenty for everyone on Lumi.

The email to send is `new-version-brevo.html`. It is `new-version.html` with
two things Brevo fills in for each person: their first name in the greeting
(or "there" when there is none), and an unsubscribe link in the footer.

---

## 1. Make the account (once)

1. Sign up at **brevo.com** with support@studywithlumi.com.
2. Say you're sending for a business; the company name is **Lumi AI**.

## 2. Let Brevo send as studywithlumi.com (once)

Without this, mail "from" support@studywithlumi.com sent by Brevo is often
put in spam, or rejected.

1. In Brevo: **Settings → Senders, Domains & Dedicated IPs → Domains → Add a
   domain**, and enter `studywithlumi.com`.
2. Brevo lists the DNS records to add. There are usually four:
   - a **TXT** record named `@` with a value starting `brevo-code:`
   - two **DKIM** records (CNAMEs named like `brevo1._domainkey` and
     `brevo2._domainkey`)
   - a **DMARC** TXT record named `_dmarc` (only if the domain has none)
3. Add them where the domain's DNS is managed:
   - **GoDaddy:** My Products → studywithlumi.com → **DNS** → Add New Record.
   - If GoDaddy says the nameservers point elsewhere (for example **Vercel**),
     add them there instead: Vercel → your project → Settings → **Domains** →
     studywithlumi.com → DNS records.
4. Copy each value exactly as Brevo shows it. Then press **Authenticate** in
   Brevo. It can take from a few minutes to a few hours to turn green.

Two rules, because the support mailbox (Microsoft 365) depends on the same
domain:

- **Don't change or delete the records that are already there**, especially
  the `MX` record and anything mentioning `outlook`, `secureserver` or
  `protection.outlook.com`. Those are what make support@ receive mail.
- **There must only ever be one SPF record** (a TXT starting `v=spf1`). If
  Brevo asks for SPF, add `include:spf.brevo.com` *inside* the existing one,
  before the last word, e.g.
  `v=spf1 include:secureserver.net include:spf.brevo.com -all`.
  A second `v=spf1` record breaks sending for both.

Then add the sender: **Senders → Add a sender** → name **Lumi AI**, email
**support@studywithlumi.com**. Brevo emails a code to that mailbox.

## 3. The list of people

1. In Lumi: **Admin → People → Export CSV** (no search or filter, so it is
   everyone).
2. Make the file Brevo wants: two columns, `EMAIL` and `FIRSTNAME`. (Ask
   Claude to make it from the export; blocked accounts and test accounts can
   be left out at the same time.)
3. In Brevo: **Contacts → Import contacts → Upload a file**, map `EMAIL` to
   email and `FIRSTNAME` to first name, and put them in a new list called
   **Lumi users**.

When it asks, say these are your customers who have an account: they are,
and the email is about the service they use.

## 4. The campaign

1. **Campaigns → Create campaign → Email**. Name it after the email (e.g.
   "New version").
2. **Sender:** Lumi AI, support@studywithlumi.com. **Recipients:** the list
   **Lumi users**. **Subject:** `A new Lumi is on its way` (or the subject of
   the email you're sending). **Preview text:** the hidden line at the top of
   the file, e.g. `Rebuilt from the ground up. Your classes, cards and
   progress come with you.`
3. **Design → Code your own → Paste your code**, and paste the whole of
   `new-version-brevo.html`.
4. **Send a test** to yourself, and open it in Gmail on your computer and on
   your phone. Check the greeting has your name and the footer has
   Unsubscribe.
5. **Schedule** or **Send now**.

Each person gets their own copy (no Bcc). Brevo shows who opened it, which
addresses bounced, and who unsubscribed. Remove bounced addresses from the
list afterwards: those people can't get any email from Lumi, support
replies included.
