# ConvoDesk — AI-Powered Multi-WhatsApp CRM

**ConvoDesk** is a full-stack AI-powered WhatsApp CRM built with **Node.js**, **Express**, **MongoDB**, **`@whiskeysockets/baileys`**, **OpenRouter**, and **React + Vite**. It lets you link **multiple WhatsApp accounts simultaneously**, automatically reply to every incoming chat with a configurable human-like delay, process **voice notes** and **images (OCR)**, ground answers in a **RAG knowledge base**, score & categorize leads (`Premium` / `Normal` / `Low`), sync inquiries to **Google Sheets** in real time, and automate follow-ups.

---

## Table of Contents

- [Key Features](#key-features)
- [System Architecture](#system-architecture)
- [Message & AI Processing Flow](#message--ai-processing-flow)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Installation & Setup](#installation--setup)
- [Environment Variables](#environment-variables)
- [WhatsApp Commands & Self-Chat Controls](#whatsapp-commands--self-chat-controls)
- [Google Sheets Integration](#google-sheets-integration)
- [API Endpoints](#api-endpoints)

---

## Key Features

- **Multi-WhatsApp Account Manager**: Link multiple WhatsApp numbers via QR Code or Phone Pairing Code, auto-restore sessions on restart, and toggle `AUTO` / `MANUAL` mode and custom AI personas per account.
- **Smart Debounced Auto-Reply (Default 15s Delay)**: Batches rapid consecutive customer messages and replies via OpenRouter (`nvidia/nemotron-3.5-lightning:free` with automatic fallback across `:free` models).
- **Voice & Image OCR Processing**:
  - **Images**: Extracts readable text (OCR) and visual context using OpenRouter free Vision (`nvidia/nemotron-3.5-super-vl:free`).
  - **Voice Notes**: Transcribes incoming WhatsApp audio via optional free Groq Whisper (`whisper-large-v3-turbo`) or OpenRouter multimodal audio (`input_audio`).
- **RAG Knowledge Base**: Upload `.txt`, `.md`, `.csv`, or `.json` files (or paste FAQs, product catalogues, and policies). Relevant chunks and prior cross-session summaries are retrieved before generating replies to prevent hallucinations.
- **Lead Scoring, Categorisation & AI Summaries**: Dynamically classifies leads into `Premium`, `Normal`, or `Low` (`0–100` score + conversion probability), detects intent/sentiment/FAQs/hot leads, and maintains a running AI summary.
- **Last 2 Weeks History Sync & On-Demand Summary**: Imports the last 14 days of WhatsApp history on link/sync without auto-replying to old chats, pushes inquiries to Google Sheets, and answers `summary` requests on WhatsApp or in the dashboard.
- **Automated Follow-Ups**: Periodically detects inactive/hot leads and sends personalized follow-up messages based on configurable inactivity thresholds.
- **Real-Time CRM Dashboard**: Split-pane Inbox with live Server-Sent Events (SSE), Human Takeover toggle, manual agent replies, analytics, and interaction logs.

---

## System Architecture

```mermaid
flowchart TD
    WA["Multiple WhatsApp Accounts (Baileys v7)"] -->|messages.upsert / history| WAM["WhatsApp Manager (whatsappManager.js)"]
    WAM --> PROC["CRM Message Processor (crmMessageProcessor.js)"]
    WAM -->|14-day history| HIST["History Sync Service (historySyncService.js)"]

    PROC -->|Voice Audio| STT["Audio Transcription (Groq Whisper / OpenRouter)"]
    PROC -->|Images| OCR["Image OCR & Vision (OpenRouter VL)"]
    PROC -->|Retrieve Context| RAG["RAG Service (ragService.js)"]
    PROC -->|Reply + Score + Summary| LLM["OpenRouter LLM (openrouterService.js)"]
    HIST -->|2-Week Summary| LLM

    PROC -->|Log & Update| DB[("MongoDB (Leads, Logs, Sessions, KB, FollowUps)")]
    HIST -->|Import & Update| DB
    PROC -->|Real-Time Sync| GS["Google Sheets (Webhook / Service Account)"]
    HIST -->|Inquiry Sync| GS

    FUP["Follow-Up Worker (followUpService.js)"] -->|Scan Inactive Leads| DB
    FUP -->|Personalized Nudge| LLM
    FUP -->|Send via Session| WAM

    API["Express REST + SSE + Socket.IO (crmRoutes.js)"] <--> DB
    API <--> WAM
    UI["React + Vite CRM Dashboard"] <-->|"/api/crm/*"| API
```

---

## Message & AI Processing Flow

```mermaid
sequenceDiagram
    participant C as Customer (WhatsApp)
    participant B as Baileys Socket (@lid / PN)
    participant P as CRM Processor
    participant R as RAG Knowledge Base
    participant AI as OpenRouter LLM
    participant DB as MongoDB + Google Sheets

    C->>B: Sends Text / Voice Note / Image
    B->>P: Resolve @lid -> @s.whatsapp.net
    opt Audio Message
        P->>AI: Transcribe Voice Note
    end
    opt Image Message
        P->>AI: Extract OCR Text & Visual Summary
    end
    P->>DB: Save Inbound Log & Emit SSE to Dashboard
    P->>P: Debounce & Wait (~15s Reply Delay)
    P->>R: Fetch Top-K Matching Docs & Prior Summaries
    P->>AI: Generate Grounded Reply + Lead Score + Summary
    AI-->>P: JSON { reply, leadCategory, leadScore, intent, summary }
    alt Mode is AUTO (No Human Takeover)
        P->>B: Send WhatsApp Reply
        B-->>C: Delivered Reply
    else Mode is MANUAL / Human Takeover
        P-->>DB: Store AI Draft for Agent Review
    end
    P->>DB: Update Lead, Outbound Log & Sync Google Sheets
```

---

## Project Structure

```text
ConvoDesk/
├── frontend/                     # React + Vite CRM Dashboard
│   ├── src/
│   │   ├── pages/
│   │   │   ├── DashboardPage.jsx # KPIs, category & sentiment analytics
│   │   │   ├── AccountsPage.jsx  # Multi-WhatsApp QR/Pair & persona controls
│   │   │   ├── InboxPage.jsx     # Split-pane chat, AI summary & takeover
│   │   │   ├── KnowledgePage.jsx # RAG document upload & management
│   │   │   ├── FollowUpsLogsPage.jsx # Follow-up queue & interaction logs
│   │   │   └── SettingsPage.jsx  # OpenRouter, delay & Google Sheets config
│   │   ├── services/api.js       # Axios + SSE client
│   │   ├── App.jsx               # Router, sidebar & optional admin login
│   │   └── index.css             # Forest-emerald & warm-stone theme
│   └── vite.config.js
├── src/
│   ├── database/connection.js    # MongoDB Mongoose connection
│   ├── models/
│   │   ├── WhatsAppSession.js    # Linked WhatsApp accounts & modes
│   │   ├── Lead.js               # Lead scores, category, summary & status
│   │   ├── MessageLog.js         # Inbound/outbound message & transcript logs
│   │   ├── KnowledgeDoc.js       # Chunked RAG documents
│   │   ├── FollowUpTask.js       # Scheduled follow-up jobs
│   │   └── CrmSettings.js        # Singleton OpenRouter/Sheets/delay settings
│   ├── routes/crmRoutes.js       # REST API & SSE stream (/api/crm/*)
│   └── services/
│       ├── whatsappManager.js    # Multi-session Baileys lifecycle & restore
│       ├── crmMessageProcessor.js # Inbound pipeline, 15s delay & self-chat
│       ├── openrouterService.js  # OpenRouter chat, vision OCR & fallbacks
│       ├── ragService.js         # Chunking & TF-IDF/keyword retrieval
│       ├── historySyncService.js # 14-day history import & 2-week summaries
│       ├── followUpService.js    # Inactive lead detection & auto follow-ups
│       ├── googleSheetsService.js # Apps Script Webhook & Service Account sync
│       └── settingsService.js    # Effective settings (.env + MongoDB)
├── sessions/                     # Baileys auth credentials (gitignored)
├── server.js                     # Express + Socket.IO + worker bootstrap
├── .env.example                  # Environment variable template
└── package.json
```

---

## Prerequisites

- **Node.js** v18+ (tested on Node v22)
- **MongoDB** (local instance or MongoDB Atlas)
- **OpenRouter API Key** (`https://openrouter.ai`)

---

## Installation & Setup

1. **Install Backend Dependencies**
   ```bash
   npm install
   ```

2. **Configure Environment Variables**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and add your `MONGODB_URI` and `OPENROUTER_API_KEY` (or configure OpenRouter & Google Sheets from the UI **Settings** tab after launching).

3. **Install & Build Frontend**
   ```bash
   cd frontend
   npm install
   npm run build
   cd ..
   ```

4. **Start the Server**
   ```bash
   npm start
   ```
   Open **`http://localhost:20921`** in your browser, go to **WhatsApp Accounts**, and link one or more WhatsApp numbers via QR code or Phone Pairing Code.

---

## Environment Variables

| Variable | Description | Default |
|---|---|---|
| `PORT` | HTTP server port | `20921` |
| `MONGODB_URI` | MongoDB connection URI | `mongodb://127.0.0.1:27017/convodesk-crm` |
| `ADMIN_PASSWORD` | Optional dashboard/API password | *(empty = unlocked)* |
| `OPENROUTER_API_KEY` | OpenRouter API key | — |
| `OPENROUTER_MODEL` | Primary OpenRouter chat model | `nvidia/nemotron-3.5-lightning:free` |
| `OPENROUTER_AUDIO_MODEL` | OpenRouter audio model | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` |
| `OPENROUTER_VISION_MODEL` | OpenRouter vision/OCR model | `nvidia/nemotron-3.5-super-vl:free` |
| `GROQ_API_KEY` | Optional free Groq Whisper key for voice STT | — |
| `BUSINESS_NAME` | Business name used in AI prompts | `ConvoDesk Business` |
| `REPLY_DELAY_SEC` | Seconds to debounce/wait before auto-replying | `15` |
| `GOOGLE_SHEETS_WEBHOOK_URL` | Google Apps Script Web App URL | — |
| `GOOGLE_SPREADSHEET_ID` | Google Sheet ID (Service Account mode) | — |
| `GOOGLE_SHEET_NAME` | Target sheet tab name | `Leads` |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Google Service Account email | — |
| `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` | Google Service Account private key | — |

---

## WhatsApp Commands & Self-Chat Controls

- **Customer Summary Request**: Any customer sending `summary`, `recap`, `2 week summary`, or `saar` receives an AI-generated summary of their last 14 days of messages.
- **Owner Self-Chat Commands** *(send from your linked WhatsApp account to itself)*:
  - `summary` / `leads summary` — Replies with a digest of all active leads from the last 2 weeks.
  - `summary <phone>` (e.g. `summary 918882775912`) — Replies with that specific contact's 2-week summary.
  - `sync sheets` / `sync 2 weeks` — Scans the last 2 weeks of leads and pushes inquiries to Google Sheets.

---

## Google Sheets Integration

ConvoDesk supports two zero-extra-package integration modes (configured in **Settings** or `.env`):

1. **Option A — Google Apps Script Webhook (Recommended / Easiest)**:
   - Open your Google Sheet -> **Extensions -> Apps Script**, paste the snippet shown on the **Settings** page, deploy as a **Web App** (Access: *Anyone*), and paste the `/exec` URL into **Google Apps Script Webhook URL**.
2. **Option B — Google Service Account**:
   - Enable the Google Sheets API in Google Cloud, share your spreadsheet with the service account email as **Editor**, and set `GOOGLE_SPREADSHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, and `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`.

---

## API Endpoints

All CRM endpoints are mounted under `/api/crm`:

| Group | Endpoints |
|---|---|
| **Auth & Events** | `GET /auth/status`, `POST /auth/login`, `GET /events` (SSE) |
| **Sessions** | `GET /sessions`, `POST /sessions/init`, `POST /sessions/pair`, `GET /sessions/:id/qr`, `PATCH /sessions/:id`, `DELETE /sessions/:id` |
| **Leads & Inbox** | `GET /leads`, `GET /leads/:id`, `PATCH /leads/:id`, `POST /leads/:id/reply`, `POST /leads/:id/sync-sheet`, `POST /leads/:id/summary-2w`, `POST /leads/sync-two-weeks` |
| **Knowledge (RAG)** | `GET /knowledge`, `POST /knowledge`, `POST /knowledge/upload`, `PATCH /knowledge/:id`, `DELETE /knowledge/:id` |
| **Follow-Ups & Logs** | `GET /followups`, `POST /followups/schedule`, `POST /followups/run-now`, `GET /logs` |
| **Analytics & Settings** | `GET /analytics`, `GET /settings`, `PUT /settings`, `POST /settings/test-openrouter` |
