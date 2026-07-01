# LoopBack Notion Sync Bridge

A lightweight local Node.js Express server that securely synchronizes job applications from the **Local Job Autofiller Chrome Extension** directly into your **Notion Database**.

By running locally on your machine, your Notion integration tokens remain strictly within your local file system (`.env`), completely decoupled and shielded from any browser-side scripts or external servers.

---

## 🛠️ Setup Instructions

### 1. Install Dependencies
Open a PowerShell or Terminal window in this directory and run:
```powershell
npm install
```

### 2. Configure Notion Credentials
Copy `.env.example` to `.env` (or edit the existing `.env` file):
```powershell
NOTION_TOKEN=secret_your_notion_internal_integration_token
NOTION_DATABASE_ID=your_32_character_database_id
PORT=1234
```

#### How to get Notion Credentials:
1. Go to [Notion Integrations](https://www.notion.so/my-integrations) and click **New integration**.
2. Give it a name (e.g., `Local Job Tracker`), choose your workspace, and save.
3. Copy the **Internal Integration Secret** (`secret_...`) into your `.env` as `NOTION_TOKEN`.
4. Create a Notion Database with the following properties:
   - **Name** (Title): Company Name
   - **Outcome** (Select): Default options like "Pending", "Interviewing", "Rejected", "Offer"
   - **Application Date** (Date)
   - **Job Link** (URL)
   - **Platform** (Select): e.g., "LinkedIn", "Greenhouse", "Workday", "Website"
   - **Position** (Rich Text)
5. In your Notion Database, click **...** (top right) -> **Connect to** -> select your integration (`Local Job Tracker`).
6. Copy the 32-character database ID from the Notion page URL into `.env` as `NOTION_DATABASE_ID`.

---

## 🚀 Running the Bridge

Execute the server locally on port 1234:
```powershell
node server.js
```

You should see:
```
🚀 LoopBack Notion Sync Bridge running on http://localhost:1234
🔗 Health Check: http://localhost:1234/health
```

If credentials are not yet configured, the bridge will run in **Mock Mode**, logging incoming applications safely to the console so you can test the Chrome Extension immediately!
