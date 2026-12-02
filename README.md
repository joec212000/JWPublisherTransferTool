# JW Publisher Transfer Tool

A web-based tool for moving publisher records between [Hourglass](https://www.hourglass-app.com/en/) and [NW Scheduler](https://nwscheduler.com/). It can pull selected publishers out of an Hourglass JSON export, and it can turn NW Scheduler PDF printouts into an Hourglass JSON transfer file.

## The Problem

Hourglass exports **all** publisher records in a single JSON file. When you need to send just one publisher's card to another congregation, you'd have to manually locate and extract that publisher's data block plus their associated field service reports. This tool automates that process.

## Privacy & Security

**All data processing happens entirely in your browser.** No publisher information -- names, addresses, phone numbers, field service reports -- is ever sent to any server. The server's only job is to serve the HTML page itself. Even if hosted in the cloud, your congregation's PII never leaves your computer.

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

Then visit [http://localhost:8000](http://localhost:8000). The PDF import is at [http://localhost:8000/import](http://localhost:8000/import), and the user guide is at [http://localhost:8000/help](http://localhost:8000/help).

## Cloud Deployment

The included `Dockerfile` makes this ready for deployment on any Docker-compatible platform:

- [Railway](https://railway.app/)
- [Render](https://render.com/)
- [Fly.io](https://fly.io/)
- Any cloud provider with container support

Since all processing is client-side, the server has no access to publisher data regardless of where it is hosted.

## Project Structure

```
├── app/
│   ├── __init__.py
│   ├── main.py            # FastAPI app (serves pages only)
│   └── templates/
│       ├── index.html      # Export UI
│       ├── import.html     # NW Scheduler PDF to Hourglass JSON
│       └── help.html
├── static/
│   ├── pdf-import.js       # PDF text to Hourglass JSON
│   └── style.css           # Custom styles
├── requirements.txt
├── Dockerfile
└── README.md
```

## Tech Stack

- **FastAPI** -- Serves the static page
- **Tailwind CSS** -- Styling (served with the app, not from a CDN)
- **Vanilla JavaScript** -- All data parsing, filtering, and export logic runs in the browser
- No database required -- fully stateless, zero server-side data processing
