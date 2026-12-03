# JW Publisher Transfer Tool

A web-based tool for moving publisher records between [Hourglass](https://www.hourglass-app.com/en/) and [NW Scheduler](https://nwscheduler.com/). It can pull selected publishers out of an Hourglass JSON export, and it can turn NW Scheduler PDF printouts into an Hourglass JSON transfer file.

## The Problem

Hourglass exports **all** publisher records in a single JSON file. When you need to send just one publisher's card to another congregation, you'd have to manually locate and extract that publisher's data block plus their associated field service reports. This tool automates that process.

## Privacy & Security

**All data processing happens entirely in your browser.** No publisher information -- names, addresses, phone numbers, field service reports -- is ever sent to any server. The server's only job is to serve the HTML page itself. Even if hosted in the cloud, your congregation's PII never leaves your computer.

Safeguards built into the pages:

- **Only the people you select are exported.** The transfer file holds the selected publishers, their address, emergency contacts, reports and privileges. Other publishers, attendance, groups, territories, totals, tags and the congregation's address and phone are left out. The free-text comments field is off unless you tick it.
- **Uploaded files are treated as untrusted.** Publisher ids must be whole numbers, and text from a file is always escaped before it is shown.
- **Size limits.** Files over 25 MB (Hourglass export or a single PDF), more than 40 PDFs at once, or PDFs with more than 300 pages in one file are refused with a message that says why. The limits live in `static/limits.js` and are unit tested. They protect the visitor's browser tab, not a server.
- **Clear "check these" notes.** After reading PDFs, the review screen lists what may be wrong or missing, grouped by person: files that were skipped or only partly read, PDFs that disagree, months with missing or very high hours, and a guessed status. The rules are in `reviewNotes` in `static/pdf-import.js`. A note with `check` severity affects the import; a `note` is for information only.
- **A reminder to delete the saved files.** The help page (section 1) explains that downloads and the Hourglass export stay on the computer until they are deleted.
- **No inline scripts or styles.** The Content Security Policy allows neither `'unsafe-inline'` nor `'unsafe-eval'`, so even a crafted file cannot run code or inject styling into the page. Tests fail if an inline script, `onclick` attribute, `<style>` element or `style=""` attribute is added.

## How It Works

### Hourglass export to NW Scheduler

1. **Upload** your full Hourglass JSON export (parsed locally in your browser)
2. **Select** one or more publishers from a searchable, sortable list
3. **Download** a filtered JSON file containing only the selected publishers and their reports

The exported file is formatted for NW Scheduler's Hourglass import, including all required sections (congregation, publishers, addresses, reports, privileges, etc.).

### NW Scheduler PDFs to Hourglass

Open **Import PDFs to Hourglass**. Drop an S-21 publisher card and a Person Information sheet. The tool reads them in the browser and downloads one Hourglass JSON file named like `Transfer_Last_First_date.json`.

In Hourglass, open **Persons**, then **Import**, and choose **Hourglass**. Select that JSON file. This brings in the publishers in the file. The arrow on that page opens **Congregation Import**, which is for moving a whole congregation. The user guide on the Help page has the full steps.

## Quick Start

### Prerequisites

- Python 3.10+

### Run Locally

```bash
# Install dependencies
pip install -r requirements.txt

# Start the server
uvicorn app.main:app --reload

# Open http://localhost:8000 in your browser
```

### Run with Docker

```bash
# Build the image
docker build -t jw-publisher-transfer .

# Run the container
docker run -p 8000:8000 jw-publisher-transfer
```

Then visit [http://localhost:8000](http://localhost:8000). That is the landing page, where visitors accept the terms. The export tool is at `/export`, the PDF import at `/import`, the user guide at `/help`, and the terms, privacy notice and licenses at `/terms`.

## Legal pages and the terms gate

- `/` is a landing page. It explains the tool, lists the key disclaimers, and asks the visitor to tick a box agreeing to the Terms of Use and Privacy Notice. Only then do the buttons for `/export` and `/import` turn on.
- The two tool pages check for that acceptance (`static/terms-gate.js`) and send visitors back to `/` if it is missing. Acceptance is one flag in `sessionStorage`. It is cleared when the tab closes, and nothing is sent anywhere. When the terms change in a way people should see again, raise `VERSION` in `terms-gate.js`.
- `/terms` holds the Terms of Use, the Privacy Notice, and the open-source and trademark notices. `/help` and `/terms` are public.
- The Privacy Notice says there are no cookies, no local storage and no network requests. `tests/test_legal_pages.py` fails if a script starts using `document.cookie`, `localStorage`, `fetch` or similar, so the notice cannot quietly become untrue. If you add analytics, logging or error reporting, update the notice first.
- This project is under the MIT License (`LICENSE`). The bundled libraries keep their own licenses in `static/vendor/LICENSE.*`, which `/terms` links to.

### Before you publish

The legal pages are drafts written to be sensible, not legal advice. Before the site goes public:

1. In `app/templates/terms.html`, replace the highlighted placeholders `[[OPERATOR NAME]]`, `[[CONTACT EMAIL]]`, `[[GOVERNING LAW]]` and `[[DATE]]`. `python scripts/build_site.py` (and so the deploy workflow) refuses to build while any remain.
2. Have a lawyer read the Terms of Use and Privacy Notice, especially the liability limit (US$100), the governing-law clause, and the statement that you are likely not a controller or processor of the data in the files. The right wording depends on where you live.
3. Check you are comfortable with the name "JW Publisher Transfer Tool" and with the domain you choose. Avoid `jw`, `hourglass`, `nwscheduler` and `official` in the domain.
4. Read the terms of service of Hourglass and New World Scheduler.

## Cloud Deployment

The included `Dockerfile` makes this ready for deployment on any Docker-compatible platform:

- [Railway](https://railway.app/)
- [Render](https://render.com/)
- [Fly.io](https://fly.io/)
- Any cloud provider with container support

Since all processing is client-side, the server has no access to publisher data regardless of where it is hosted.

### Static hosting on AWS (S3 + CloudFront)

The app has no server-side logic, so it can be served as plain files. `infra/` is an AWS CDK app that creates a private S3 bucket, a CloudFront distribution (the bucket is reachable only through CloudFront), the same security headers the local app sends, and a GitHub Actions deploy role with no stored access keys.

```bash
# Build the static site into dist/
python scripts/build_site.py

# One-time: create the infrastructure (needs AWS credentials and `cdk bootstrap aws://ACCOUNT/us-east-1`)
cd infra && npm install && npx cdk deploy
```

`cdk deploy` prints the bucket name, distribution ID, and deploy role ARN. Save them as GitHub repository **variables** named `SITE_BUCKET`, `CLOUDFRONT_DISTRIBUTION_ID`, and `AWS_DEPLOY_ROLE_ARN`. After that, every push to `main` runs the tests, builds the site, uploads it, and clears the CloudFront cache (`.github/workflows/deploy-site.yml`).

Custom domain (optional, and required to enforce TLS 1.2 or later):

```bash
npx cdk deploy \
  -c domainName=transfer.example.org \
  -c hostedZoneId=Z0123456789ABC \
  -c hostedZoneName=example.org
```

If the account already has a GitHub OIDC provider, add `-c existingGithubOidcProviderArn=arn:aws:iam::ACCOUNT:oidc-provider/token.actions.githubusercontent.com`.

### Updating the bundled libraries

jsPDF and pdf.js are copied into `static/vendor/` so the pages load nothing from other hosts. Their versions are pinned in `vendor/package.json`, and Dependabot opens a pull request when a new release or security advisory appears. To apply an update:

```bash
cd vendor && npm install --ignore-scripts && npm audit && cd ..
python scripts/update_vendor.py        # copies the files and rewrites static/vendor/SHA256SUMS
python -m unittest discover -s tests   # fails if a vendored file does not match its checksum
```

After a pdf.js upgrade, check a few real S-21 and Person Information PDFs on the import page. Newer pdf.js versions have changed how text is split into pieces before (see `normalizeItems` in `static/pdf-import.js`).

### Changing the styles

The pages use Tailwind utility classes. They are compiled ahead of time into `static/tailwind.css` (about 17 KB), so the browser never builds styles itself and the Content Security Policy can forbid inline styles. After adding or changing a class in a template or a script under `static/`, rebuild and commit the file:

```bash
cd vendor && npm ci --ignore-scripts && cd ..   # once
python scripts/build_css.py                      # rewrites static/tailwind.css
```

Theme colours live in `styles/tailwind.config.js`; hand-written rules stay in `static/style.css`. Do not add `<style>` elements or `style=""` attributes: the browser will block them and a test fails. CI rebuilds the CSS and fails if the committed file is stale.

The security headers live in `app/main.py`. After changing them, run `python scripts/export_security_headers.py` to refresh `infra/security-headers.json`; the test suite (`python -m unittest discover -s tests`) fails if the two drift apart.

## Project Structure

```
├── app/
│   ├── __init__.py
│   ├── main.py            # FastAPI app (serves pages only)
│   └── templates/
│       ├── index.html      # Landing page: what it does, disclaimers, accept the terms
│       ├── export.html     # Export UI (needs accepted terms)
│       ├── import.html     # NW Scheduler PDF to Hourglass JSON (needs accepted terms)
│       ├── terms.html      # Terms of Use, Privacy Notice, licenses and notices
│       └── help.html
├── static/
│   ├── export-app.js       # Export page logic (selection, letters, download)
│   ├── export-filter.js    # What goes into a transfer file (unit tested)
│   ├── limits.js           # File size and count limits, plain-language errors (unit tested)
│   ├── import-app.js       # PDF import page logic
│   ├── pdf-import.js       # PDF text to Hourglass JSON
│   ├── dom-events.js       # Event handling (no inline onclick attributes)
│   ├── terms-gate.js       # Sends visitors to the landing page until they accept (unit tested)
│   ├── landing.js          # Landing page: tick the box, open a tool
│   ├── tailwind.css        # Compiled Tailwind (generated, committed)
│   └── style.css           # Custom styles
├── styles/                 # Tailwind input and config (theme colours)
├── scripts/
│   ├── build_css.py                 # Compiles Tailwind into static/tailwind.css
│   ├── build_site.py                # Builds the static site into dist/ (hashed asset URLs)
│   ├── export_security_headers.py   # Copies app headers to infra/
│   └── update_vendor.py             # Copies jsPDF and pdf.js from vendor/ into static/vendor/
├── vendor/                 # package.json pinning jsPDF and pdf.js (watched by Dependabot)
├── infra/                  # AWS CDK app: S3 + CloudFront + GitHub deploy role
├── tests/                  # Header sync, no-inline-code, export-filter, PDF parser, limits, terms gate, privacy promises, vendor and build tests
├── LICENSE                 # MIT, for the code in this project
├── .github/workflows/deploy-site.yml
├── requirements.txt
├── Dockerfile
└── README.md
```

## Tech Stack

- **FastAPI** -- Serves the static page
- **Tailwind CSS** -- Styling, compiled ahead of time into one small file (no runtime, no CDN)
- **Vanilla JavaScript** -- All data parsing, filtering, and export logic runs in the browser
- No database required -- fully stateless, zero server-side data processing
