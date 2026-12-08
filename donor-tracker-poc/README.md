# Donor Tracker (POC)

A small donor tracker for a nonprofit serving Native American communities.
Google Sheets is the database, Google Apps Script is the backend, and an
Apps Script web app is the front end. Everything stays inside the
organization's own Google account: no outside servers, no subscription.

## What it does

- **Overview**: money raised by year and month, gifts, donors, average gift,
  first-time donors, and how many of last year's donors gave again.
  Totals by fund (with progress toward goals) and by donor type.
- **Reach out**: everyone who gave last year but hasn't yet this year,
  largest first, with "Do not contact" donors flagged.
- **Thank-you queue**: filter to gifts nobody has thanked yet and mark a batch
  thanked in one click.
- **Donors**: search, filter by type, and open a profile with contact details
  and full giving history. Donor types include Tribal Nation, Foundation,
  Corporation and Government alongside individuals.
- **Gifts**: one-time, recurring, pledge payments, grants, in-kind (with a
  description and fair market value) and event gifts, tied to a fund and an
  optional campaign or appeal.
- **Grants**: track each application from idea to closeout (Prospect, Writing,
  Submitted, Awarded, Active, Closed, Declined) with requested and awarded
  amounts, grant period, program contact and restrictions. Payments are
  recorded as gifts tied to the grant, so you can see awarded vs. received.
  Each grant has its own deadlines (application, interim and final reports,
  renewals, site visits) that you check off as you go; anything overdue or due
  in the next 60 days shows on the Overview and Grants pages. Pipeline numbers:
  pending requests, awarded this year, success rate, and money still to come.
- **Funds**: the programs gifts and grants support. Seeded with General Operating,
  Language Revitalization, Youth & Scholarships, Elders Program,
  Food Sovereignty and Emergency Relief; rename or add your own.
- **CSV export** of donors and gifts.

### Handling donor information with care

- **Tribal affiliation** is optional free text. Record only what a donor has
  chosen to share, in their own words. It is never required or inferred.
- **Anonymous** and **Do not contact** flags travel with the donor and show
  up wherever the donor is listed.
- **The data lives in your Sheet.** The organization owns it, controls who
  can open it, and can export or delete it at any time.

## Layout

```
donor-tracker-poc/
  src/                 <- everything clasp pushes to Apps Script
    appsscript.json    manifest (V8, scopes, web app settings)
    Code.gs            doGet, menu, setup(), sample data, access check
    Api.gs             functions the browser calls (save/delete/summary/export)
    Grants.gs          grants, grant deadlines, grant reporting
    Db.gs              Sheets table helpers, locking, date/formula handling
    Schema.gs          tab columns, picklists, default funds
    Index.html         page markup and dialogs
    Styles.html        CSS
    App.html           browser JavaScript
  test/                Node tests that run the server code on mock sheets
  dev/preview.js       local preview of the real UI, no Google account needed
```

## Try it locally

```sh
cd donor-tracker-poc
npm test           # backend tests
npm run preview    # http://localhost:8787, seeded with fictional sample data
```

The preview runs the real `.gs` files and the real front end against
in-memory sheets, so it is a faithful check of the UI before you push.

## Deploy to Google

**Option A: copy and paste (no tools)**

1. Create a new Google Sheet, e.g. "Donor Tracker Data".
2. **Extensions → Apps Script**. Create files matching everything in `src/`
   (`.gs` files as Script, `.html` files as HTML, same names without the
   extension) and paste the contents in. Turn on
   **Project Settings → Show "appsscript.json"** and paste that too.
3. Pick `setup` in the function dropdown and **Run**. Approve the permissions.
4. Optional: run `loadSampleData` to see a populated dashboard (it includes
   sample grants; on a Sheet that already has the older sample data, run
   `loadSampleGrants` instead). Delete those
   rows from the Sheet before going live.
5. **Deploy → New deployment → Web app**. Open the URL it gives you.

**Option B: clasp**

```sh
npm install
npx clasp login
# Bind to a Sheet: open the Sheet → Extensions → Apps Script → Project Settings → copy the Script ID
cp .clasp.json.example .clasp.json   # paste the Script ID in
npm run push
```

Then run `setup` once from the editor and create the web app deployment
as in steps 3–5 above. Later changes: `npm run push`, then
**Deploy → Manage deployments → Edit → New version** to update the live URL.

New tabs and columns (like Grants) are added to an existing Sheet
automatically the next time the app loads, so updating never needs a re-setup.

## Who can see it

The app runs as the account that deployed it, so donor data stays readable
only through the app and the Sheet itself.

- `appsscript.json` sets web app access to **DOMAIN**: anyone signed in to the
  organization's Google Workspace. On a personal Gmail account change it to
  `"MYSELF"` (or pick "Only myself" when deploying), since DOMAIN only exists
  for Workspace.
- To narrow it further, add a Script Property (**Project Settings →
  Script properties**) named `ALLOWED_USERS` with a comma-separated list of
  emails. Anyone else gets an access message, and every API call checks it.
  Google only reveals a visitor's email to the app when both are in the same
  Workspace domain, so use this allowlist with Workspace accounts.
- Keep the Sheet itself shared only with staff who should see donor records.

## Known limits (it's a POC)

- Reads whole tabs on each load. Fine into the low thousands of gifts; past
  that, page the reads or move to a database.
- No audit history beyond `createdAt`/`updatedAt` on each row.
- No receipt or thank-you letter generation yet. Natural next steps: merge
  into a Google Docs template, or send through Gmail from Apps Script.
- No pledge schedules or recurring-gift tracking beyond tagging the gift type.
- Grant deadlines aren't emailed or put on a calendar yet; they show in the app.
- Not a substitute for an accountant's review of how gifts are recorded for
  tax receipts.
