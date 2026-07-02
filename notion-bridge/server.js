require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Client } = require('@notionhq/client');
const multer = require('multer');
const { PDFParse } = require('pdf-parse');

const app = express();
const PORT = process.env.PORT || 1234;
const upload = multer({ storage: multer.memoryStorage() });

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Initialize Notion Client lazily or check environment variables
const getNotionClient = (customToken) => {
  const token = customToken || process.env.NOTION_TOKEN;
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

// Config Test Endpoint
app.post('/api/config-test', async (req, res) => {
  try {
    const { notionToken, notionDbId } = req.body;
    const client = getNotionClient(notionToken);
    const dbId = notionDbId || process.env.NOTION_DATABASE_ID;
    if (!client || !dbId || dbId === 'xxx') {
      return res.status(400).json({ success: false, error: 'Missing Notion Token or Database ID' });
    }
    const db = await client.databases.retrieve({ database_id: dbId });
    return res.status(200).json({ success: true, message: `Connected to DB: ${db.title?.[0]?.plain_text || 'Database'}` });
  } catch (err) {
    console.error('Config test failed:', err);
    return res.status(400).json({ success: false, error: err.message || 'Invalid Notion Token or Database ID' });
  }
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

// Resume Parsing Endpoint
app.post('/api/parse-resume', upload.single('resume'), async (req, res) => {
  try {
    let rawText = '';

    if (req.file && req.file.buffer) {
      const parser = new PDFParse({ data: req.file.buffer });
      const parsedResult = await parser.getText();
      rawText = typeof parsedResult === 'string' ? parsedResult : (parsedResult?.text || parsedResult?.pages?.map(p => p.text).join('\n') || '');
    } else if (req.body && req.body.text) {
      rawText = req.body.text;
    }

    if (typeof rawText !== 'string') rawText = String(rawText || '');
    if (!rawText || rawText.trim().length === 0) {
      return res.status(400).json({ success: false, error: 'No text found in uploaded resume' });
    }

    // Heuristic Regex Extractions
    const emailMatch = rawText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    const phoneMatch = rawText.match(/(\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/);
    const linkedinMatch = rawText.match(/https?:\/\/(www\.)?linkedin\.com\/in\/[a-zA-Z0-9_-]+/i);
    const githubMatch = rawText.match(/https?:\/\/(www\.)?github\.com\/[a-zA-Z0-9_-]+/i);
    const yoeMatch = rawText.match(/(\d+)[\+\-\s]*years?/i);

    // Estimate Full Name (usually top 1-2 lines of resume)
    const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 2);
    let fullName = 'Applicant Name';
    for (const line of lines.slice(0, 5)) {
      if (!line.includes('@') && !line.includes('http') && !/\d{3}/.test(line) && line.length < 40) {
        fullName = line;
        break;
      }
    }

    // Estimate Skills
    let skills = 'JavaScript, TypeScript, React, Node.js';
    const skillsLine = lines.find(l => /^skills[:\s]/i.test(l) || /technologies[:\s]/i.test(l));
    if (skillsLine) {
      skills = skillsLine.replace(/^(skills|technologies)[:\s]+/i, '').trim();
    }

    // Estimate Summary
    let summary = lines.slice(1, 4).join(' ').slice(0, 300);

    const profile = {
      fullName,
      email: emailMatch ? emailMatch[0] : '',
      phone: phoneMatch ? phoneMatch[0] : '',
      linkedin: linkedinMatch ? linkedinMatch[0] : '',
      github: githubMatch ? githubMatch[0] : '',
      yearsOfExperience: yoeMatch ? `${yoeMatch[1]}+ years` : '3+ years',
      salaryExpectation: '$140k - $160k USD',
      noticePeriod: '2 weeks',
      sponsorship: 'No',
      summary,
      skills
    };

    // Try refining via local LLM if online on port 8080
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const llmRes = await fetch('http://localhost:8080/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [
            {
              role: 'system',
              content: 'Extract the following JSON fields from the provided resume text: fullName, email, phone, linkedin, github, yearsOfExperience, summary, skills. Return ONLY JSON.'
            },
            {
              role: 'user',
              content: rawText.slice(0, 3000)
            }
          ],
          temperature: 0.0,
          max_tokens: 800
        }),
        signal: controller.signal
      }).catch(() => null);
      clearTimeout(timeout);

      if (llmRes && llmRes.ok) {
        const llmData = await llmRes.json();
        let content = llmData.choices?.[0]?.message?.content?.trim() || '';
        if (content.startsWith('```json')) content = content.replace(/^```json/, '').replace(/```$/, '').trim();
        else if (content.startsWith('```')) content = content.replace(/^```/, '').replace(/```$/, '').trim();
        const parsed = JSON.parse(content);
        Object.assign(profile, parsed);
      }
    } catch (llmErr) {
      // Keep heuristic profile if LLM offline/fails
    }

    console.log(`📄 Resume Parsed Successfully for: ${profile.fullName}`);
    return res.status(200).json({ success: true, profile, rawText });
  } catch (err) {
    console.error('❌ Resume Parse Error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Failed to parse resume' });
  }
});

// Sync Endpoint
app.post('/api/sync', async (req, res) => {
  try {
    const {
      companyName = 'Unknown Company',
      jobUrl = '',
      jobDescription = '',
      platform = 'Linkedin',
      position = 'Untitled Position',
      outcome = 'Pending',
      applicationDate = new Date().toISOString().split('T')[0],
      yoeRequirements = '',
      notionToken,
      notionDbId,
    } = req.body;

    const notion = getNotionClient(notionToken);
    const databaseId = notionDbId || process.env.NOTION_DATABASE_ID;

    if (!notion || !databaseId || databaseId === 'xxx') {
      console.log('⚠️ [Mock Sync] Notion credentials not provided. Logging payload locally:');
      console.log(JSON.stringify({ companyName, position, platform, outcome, applicationDate, jobUrl, yoeRequirements }, null, 2));
      return res.status(200).json({
        success: true,
        mock: true,
        message: 'Application recorded locally (Configure Notion token & database ID in extension ⚙️ Settings)',
        data: { companyName, position, platform, outcome, applicationDate, yoeRequirements },
      });
    }

    // Retrieve user's database schema first to dynamically adapt property names and types
    console.log(`📡 Inspecting schema for Notion Database: ${databaseId}`);
    const dbInfo = await notion.databases.retrieve({ database_id: databaseId });
    const dbProps = dbInfo.properties || {};
    const properties = {};

    // 1. Every database has exactly ONE title property
    const titlePropName = Object.keys(dbProps).find(k => dbProps[k].type === 'title');
    if (titlePropName) {
      properties[titlePropName] = {
        title: [{ text: { content: companyName || 'Unknown Company' } }],
      };
    }

    // 2. Helper to dynamically populate properties based on their actual schema type
    const setProp = (candidateNames, val) => {
      if (!val) return;
      const targetName = Object.keys(dbProps).find(k =>
        candidateNames.some(c => c.toLowerCase() === k.toLowerCase())
      );
      if (!targetName || targetName === titlePropName) return; // Skip if non-existent or already set

      const type = dbProps[targetName].type;
      if (type === 'rich_text') {
        properties[targetName] = { rich_text: [{ text: { content: String(val) } }] };
      } else if (type === 'select') {
        properties[targetName] = { select: { name: String(val) } };
      } else if (type === 'multi_select') {
        properties[targetName] = { multi_select: [{ name: String(val) }] };
      } else if (type === 'date') {
        properties[targetName] = { date: { start: String(val) } };
      } else if (type === 'url') {
        properties[targetName] = { url: String(val) };
      }
    };

    setProp(['Outcome', 'Status', 'State'], outcome || 'Pending');
    setProp(['Platform', 'Source', 'Job Board'], platform || 'Linkedin');
    setProp(['Application Date', 'Date Applied', 'Date', 'Applied Date'], applicationDate);
    setProp(['Position', 'Role', 'Job Title', 'Title'], position);
    setProp(['YOE requirements', 'YOE', 'Experience', 'Years of Experience'], yoeRequirements);
    setProp(['Job Link', 'URL', 'Link', 'Job URL'], jobUrl && (jobUrl.startsWith('http://') || jobUrl.startsWith('https://')) ? jobUrl : null);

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
