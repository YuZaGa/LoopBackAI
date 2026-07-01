require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Client } = require('@notionhq/client');

const app = express();
const PORT = process.env.PORT || 1234;

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Initialize Notion Client lazily or check environment variables
const getNotionClient = () => {
  const token = process.env.NOTION_TOKEN;
  if (!token || token === 'secret_xxx') {
    return null;
  }
  return new Client({ auth: token });
};

// Health Check Endpoint
app.get('/health', (req, res) => {
  const isConfigured = Boolean(
    process.env.NOTION_TOKEN &&
    process.env.NOTION_TOKEN !== 'secret_xxx' &&
    process.env.NOTION_DATABASE_ID &&
    process.env.NOTION_DATABASE_ID !== 'xxx'
  );

  res.status(200).json({
    status: 'ok',
    message: 'LoopBack Notion Bridge is running',
    configured: isConfigured,
    port: PORT,
    timestamp: new Date().toISOString(),
  });
});

// Helper function to chunk large text blocks into Notion paragraphs (< 2000 chars)
function createMarkdownBlocks(text) {
  if (!text || typeof text !== 'string') return [];
  
  // Split paragraphs by newlines
  const paragraphs = text.split(/\r?\n/).map(p => p.trim()).filter(Boolean);
  const blocks = [];

  for (const para of paragraphs) {
    // If a single paragraph is longer than 1800 chars, chunk it
    let remaining = para;
    while (remaining.length > 0) {
      const chunk = remaining.slice(0, 1800);
      remaining = remaining.slice(1800);
      blocks.push({
        object: 'block',
        type: 'paragraph',
        paragraph: {
          rich_text: [
            {
              type: 'text',
              text: {
                content: chunk,
              },
            },
          ],
        },
      });
    }
  }

  // Cap at 100 children blocks per Notion API limits
  return blocks.slice(0, 100);
}

// Sync Endpoint
app.post('/api/sync', async (req, res) => {
  try {
    const {
      companyName = 'Unknown Company',
      jobUrl = '',
      jobDescription = '',
      platform = 'Website',
      position = 'Untitled Position',
      outcome = 'Pending',
      applicationDate = new Date().toISOString().split('T')[0],
    } = req.body;

    const notion = getNotionClient();
    const databaseId = process.env.NOTION_DATABASE_ID;

    if (!notion || !databaseId || databaseId === 'xxx') {
      console.log('⚠️ [Mock Sync] Notion not fully configured in .env. Logging payload locally:');
      console.log(JSON.stringify({ companyName, position, platform, outcome, applicationDate, jobUrl }, null, 2));
      return res.status(200).json({
        success: true,
        mock: true,
        message: 'Application recorded locally (Notion credentials not configured yet in .env)',
        data: { companyName, position, platform, outcome, applicationDate },
      });
    }

    // Prepare properties matching PRD Section 4.3
    const properties = {
      Name: {
        title: [
          {
            text: {
              content: companyName,
            },
          },
        ],
      },
      Outcome: {
        select: {
          name: outcome || 'Pending',
        },
      },
      'Application Date': {
        date: {
          start: applicationDate,
        },
      },
      Platform: {
        select: {
          name: platform || 'Website',
        },
      },
      Position: {
        rich_text: [
          {
            text: {
              content: position,
            },
          },
        ],
      },
    };

    // Add Job Link only if valid URL provided
    if (jobUrl && (jobUrl.startsWith('http://') || jobUrl.startsWith('https://'))) {
      properties['Job Link'] = {
        url: jobUrl,
      };
    }

    const children = createMarkdownBlocks(jobDescription);

    console.log(`📡 Sending application to Notion Database: ${companyName} - ${position}`);

    const response = await notion.pages.create({
      parent: { database_id: databaseId },
      properties,
      children: children.length > 0 ? children : undefined,
    });

    console.log(`✅ Successfully synced page ID: ${response.id}`);

    res.status(200).json({
      success: true,
      mock: false,
      pageId: response.id,
      url: response.url,
      message: `Successfully added ${position} at ${companyName} to Notion!`,
    });
  } catch (error) {
    console.error('❌ Notion Sync Error:', error.body || error.message || error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to sync with Notion',
      details: error.body || null,
    });
  }
});

app.listen(PORT, () => {
  console.log(`🚀 LoopBack Notion Sync Bridge running on http://localhost:${PORT}`);
  console.log(`🔗 Health Check: http://localhost:${PORT}/health`);
});
