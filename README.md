# 🚀 LoopBack AI: Local Job Autofiller & Tracker

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Chrome%20Extension-Manifest%20V3-4285F4.svg)](#)
[![Node.js Bridge](https://img.shields.io/badge/Node.js-Express%20Bridge-339933.svg)](#)
[![Privacy: 100% Local](https://img.shields.io/badge/Privacy-100%25%20Local-brightgreen.svg)](#)

![LoopBack AI Preview](assets/preview.png)

A highly optimized, fully private browser extension and Node.js bridge that automates repetitive job application data entry while maintaining a human-in-the-loop verification system.

All data processing occurs locally on your machine via local GGUF models (`llama-server`) and a secure local Express server, ensuring **complete data privacy** and **zero API inference costs**.

---

## ✨ Features

- **⚡ Fast-Track Filter**: Instantly fills Name, Email, Phone, and LinkedIn via regex matchers.
- **🧠 Local AI Field Analysis**: Queries a local LLM running on port `8080` (`llama-server`) to predict complex form questions without leaking personal data to cloud APIs.
- **🎨 Visual File Drop & Highlights**: Highlights `<input type="file">` containers in amber with a live resume drop-zone badge.
- **🛡️ Event Spoofing**: Bypasses React 16+ / Vue state trackers (`_valueTracker`) by dispatching native `input` and `change` events.
- **🧑‍💻 Human-in-the-Loop Review**: Popup staging drawer renders AI predictions, fast-track fields, and amber `[NEED_INPUT]` boxes before live DOM injection.
- **🧠 Local Knowledge Bank**: Learns from user corrections and applies them automatically to future applications.
- **📓 Direct Notion Database Sync**: Seamlessly pushes application metadata and full job descriptions into your Notion tracking dashboard via a local secure bridge (`port 1234`).

---

## 🏗️ Architecture & Component Overview

```text
[ Job Portal Webpage ]
         │
   (DOM Scraping)
         ▼
[ Chrome Extension ] ◄──────── (Human Review via Popup)
         │
         ├──────────────────────────────┐
  (Port 8080 JSON POST)         (Port 1234 JSON POST)
         ▼                              ▼
[ llama-server ]                 [ server.js Bridge ]
         │                              │
(Answers Complex Fields)         (Formats Notion Payload)
                                        │
                                        ▼
                              [ Notion Database ]
```

### 📁 Repository Structure

```text
LoopBackJobs/
├── extension/          # Chrome Extension (Manifest V3)
│   ├── manifest.json   # Extension metadata and permissions
│   ├── background.js   # Service worker for API requests
│   ├── content.js      # DOM scraper, form detector & filler
│   ├── content.css     # Injected UI styles & highlights
│   ├── popup.html/js   # Staging UI drawer & human review
│   └── icons/          # Extension icon assets
├── notion-bridge/      # Local Node.js Express Server
│   ├── server.js       # Sync listener (Port 1234)
│   ├── package.json    # Bridge dependencies
│   └── .env.example    # Notion configuration template
├── .gitignore          # Git exclusion rules
├── LICENSE             # MIT License
└── README.md           # Documentation
```

---

## 🚀 Getting Started

### Prerequisites
- **Node.js**: v18.x or higher
- **Google Chrome** (or Chromium-based browser)
- **Local LLM Server**: [`llama.cpp`](https://github.com/ggerganov/llama.cpp) / `llama-server` running any instruction-tuned GGUF model

---

### Step 1: Ignite the Local LLM (Terminal 1)
Open PowerShell / Terminal and launch `llama-server` on port `8080` pointing to your local GGUF model:
```powershell
llama-server -m "C:\path\to\your-model.gguf" --port 8080 -ngl 999
```

---

### Step 2: Start the Notion Sync Bridge (Terminal 2)
Navigate to the `notion-bridge` directory, install dependencies, and configure your Notion environment:
```powershell
cd notion-bridge
npm install
cp .env.example .env   # Configure NOTION_TOKEN and NOTION_DATABASE_ID
node server.js
```
*Note: If credentials are not configured, the bridge runs in **Mock Mode**, safely logging applications to the terminal for testing.*

---

### Step 3: Load the Chrome Extension
1. Open Google Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** in the top right corner.
3. Click **Load unpacked** and select the `extension/` folder inside this repository.
4. Pin the **LoopBack AI** icon to your browser toolbar.

---

## 💡 Usage Workflow

1. **Navigate**: Open any job application page (e.g., LinkedIn Easy Apply, Greenhouse, Lever, Workday).
2. **Verify Connections**: Click the extension icon and ensure status indicators show green for `LLM: 8080` and `Bridge: 1234`.
3. **Analyze**: Click **Run AI Field Analysis** to scrape form inputs and query the local LLM.
4. **Review & Fill**: Inspect staging predictions in the popup drawer, answer any missing `[NEED_INPUT]` fields, and click **Confirm & Fill Live Form**.
5. **Track**: Click **Sync Application to Notion** to save the job post directly to your database.

---

## 📓 Notion Integration & Dynamic Schema Setup

LoopBack AI includes an intelligent **Dynamic Schema Adapter**. You do not need to strictly follow exact column names or data types—our bridge automatically queries your Notion table schema (`notion.databases.retrieve`) and formats the payload structure to match your columns seamlessly!

### 1. Connect Your Credentials in Extension Settings
1. Click the **⚙️ Gear Icon** at the top right of the LoopBack AI Chrome Extension popup.
2. Paste your **Notion Internal Integration Token** (`secret_...`).
3. Paste your 32-character **Notion Database ID** (found in the URL of your Notion database page).
4. Click **Save & Test Connection**.

### 2. Supported Database Column Auto-Mapping
When you push a job application, our adapter detects and maps the following properties in your Notion table:

| Property / Concept | Recommended Column Names | Supported Notion Types | Behavior |
| :--- | :--- | :--- | :--- |
| **Primary Title** | `Company`, `Company Name`, `Name` | `Title` (Primary Column) | Auto-detected regardless of column name; stores company name. |
| **Position / Role** | `Position`, `Role`, `Job Title` | `Rich Text` | Stores the applied job title. |
| **Outcome / Status**| `Outcome`, `Status`, `State` | `Multi-select` or `Select` | Stores application status (defaults to `Pending`). Auto-formats based on your column type. |
| **Platform / Source**| `Platform`, `Source`, `Job Board`| `Multi-select` or `Select` | Stores source platform (`LinkedIn`, `Greenhouse`, etc.). Auto-formats based on your column type. |
| **Application Date**| `Application Date`, `Date Applied`| `Date` | Stores the application submission date (`YYYY-MM-DD`). |
| **Job Link** | `Job Link`, `URL`, `Link` | `URL` | Stores the direct web URL of the job posting. |
| **Experience Req.** | `YOE requirements`, `Experience` | `Rich Text` | Stores extracted minimum/preferred years of experience. |
| **Page Content** | *Page Body* | *Markdown Blocks* | The full job description text is automatically added as clean Markdown blocks inside the Notion page! |

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
