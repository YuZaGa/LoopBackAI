/**
 * LoopBack AI Job Autofiller & Tracker - Popup Logic
 * Manages UI state, profile persistence, server heartbeats, AI analysis, and Notion sync.
 */

document.addEventListener('DOMContentLoaded', async () => {
  const isSidebarMode = window.location.search.includes('mode=sidebar') || window.parent !== window;
  const btnCloseSidebar = document.getElementById('btn-close-sidebar');
  if (isSidebarMode) {
    document.body.classList.add('sidebar-mode');
    if (btnCloseSidebar) {
      btnCloseSidebar.style.display = 'flex';
      btnCloseSidebar.addEventListener('click', () => {
        window.parent.postMessage({ action: 'LOOPBACK_CLOSE_SIDEBAR' }, '*');
      });
    }
  }

  // State variables
  let currentFields = [];
  let currentMetadata = null;
  let currentAnswers = {};
  let masterProfile = {};
  let knowledgeBank = {};
  let notionToken = '';
  let notionDbId = '';

  // DOM Elements
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabPanes = document.querySelectorAll('.tab-pane');
  const statusLlm = document.getElementById('status-llm');
  const statusBridge = document.getElementById('status-bridge');
  
  const btnAnalyze = document.getElementById('btn-analyze');
  const jobOverview = document.getElementById('job-overview');
  const jobPlatform = document.getElementById('job-platform');
  const jobCompany = document.getElementById('job-company');
  const jobPosition = document.getElementById('job-position');
  
  const reviewDrawer = document.getElementById('review-drawer');
  const fieldsCount = document.getElementById('fields-count');
  const fieldsList = document.getElementById('fields-list');
  const btnConfirmFill = document.getElementById('btn-confirm-fill');
  const btnSyncNotion = document.getElementById('btn-sync-notion');
  const chkSaveKb = document.getElementById('chk-save-kb');

  // Profile fields
  const btnSaveProfile = document.getElementById('btn-save-profile');
  const profFields = {
    fullName: document.getElementById('prof-fullname'),
    email: document.getElementById('prof-email'),
    phone: document.getElementById('prof-phone'),
    linkedin: document.getElementById('prof-linkedin'),
    github: document.getElementById('prof-github'),
    yearsOfExperience: document.getElementById('prof-yoe'),
    salaryExpectation: document.getElementById('prof-salary'),
    noticePeriod: document.getElementById('prof-notice'),
    sponsorship: document.getElementById('prof-sponsorship'),
    summary: document.getElementById('prof-summary'),
    skills: document.getElementById('prof-skills')
  };

  // Knowledge bank elements
  const btnAddKb = document.getElementById('btn-add-kb');
  const kbQuestion = document.getElementById('kb-question');
  const kbAnswer = document.getElementById('kb-answer');
  const kbRulesList = document.getElementById('kb-rules-list');

  // LLM Resume Toolkit elements
  const btnCopyPrompt = document.getElementById('btn-copy-prompt');
  const llmJsonInput = document.getElementById('llm-json-input');
  const btnApplyJson = document.getElementById('btn-apply-json');

  // ==========================================
  // 1. STORAGE LOAD & INITIALIZATION
  // ==========================================
  async function loadStorage() {
    const data = await chrome.storage.local.get(['profile', 'knowledgeBank', 'notionToken', 'notionDbId']);
    notionToken = data.notionToken || '';
    notionDbId = data.notionDbId || '';
    const inputToken = document.getElementById('setting-notion-token');
    const inputDb = document.getElementById('setting-notion-db');
    if (inputToken) inputToken.value = notionToken;
    if (inputDb) inputDb.value = notionDbId;

    masterProfile = data.profile || {
      fullName: 'Alex Rivera',
      email: 'alex@example.com',
      phone: '+1 (555) 234-5678',
      linkedin: 'https://linkedin.com/in/alexrivera',
      github: 'https://github.com/alexrivera',
      yearsOfExperience: '5+ years',
      salaryExpectation: '$140k - $160k USD',
      noticePeriod: '2 weeks',
      sponsorship: 'No',
      summary: 'Senior Full Stack Engineer with 5+ years building scalable web apps with Node.js, React, and local AI integrations.',
      skills: 'JavaScript, TypeScript, React, Node.js, Express, C++, Python, SQL'
    };
    knowledgeBank = data.knowledgeBank || {
      'Are you willing to relocate?': 'Yes, with relocation assistance',
      'Are you legally authorized to work in the United States?': 'Yes',
      'Do you now or in the future require visa sponsorship?': 'No'
    };

    populateProfileForm();
    renderKnowledgeBank();
  }

  function populateProfileForm() {
    for (const [key, el] of Object.entries(profFields)) {
      if (el && masterProfile[key] && typeof masterProfile[key] !== 'object') {
        el.value = masterProfile[key];
      }
    }
    renderDynamicCareerSections();
  }

  function renderDynamicCareerSections() {
    const container = document.getElementById('dynamic-career-sections');
    if (!container) return;
    container.innerHTML = '';

    // 1. Employment History
    if (Array.isArray(masterProfile.employmentHistory) && masterProfile.employmentHistory.length > 0) {
      const section = document.createElement('div');
      section.innerHTML = `<div class="dynamic-section-title">💼 Employment History (${masterProfile.employmentHistory.length})</div>`;
      masterProfile.employmentHistory.forEach(job => {
        const card = document.createElement('div');
        card.className = 'dynamic-item-card';
        const techs = Array.isArray(job.technologies) ? job.technologies.map(t => `<span class="dynamic-badge">${escapeHtml(t)}</span>`).join('') : '';
        const achs = Array.isArray(job.achievements) && job.achievements.length > 0 ? `<ul class="dynamic-list">${job.achievements.map(a => `<li>${escapeHtml(a)}</li>`).join('')}</ul>` : '';
        card.innerHTML = `
          <div class="dynamic-item-header">
            <span class="dynamic-item-title">${escapeHtml(job.role || 'Role')}</span>
            <span class="dynamic-item-sub">${escapeHtml(job.company || 'Company')}</span>
          </div>
          <div class="dynamic-item-date">${escapeHtml(job.startDate || '')} - ${escapeHtml(job.endDate || 'Present')} (${escapeHtml(job.duration || '')})</div>
          ${techs ? `<div class="dynamic-badges">${techs}</div>` : ''}
          ${achs}
        `;
        section.appendChild(card);
      });
      container.appendChild(section);
    }

    // 2. Projects
    if (Array.isArray(masterProfile.projects) && masterProfile.projects.length > 0) {
      const section = document.createElement('div');
      section.innerHTML = `<div class="dynamic-section-title">🚀 Notable Projects (${masterProfile.projects.length})</div>`;
      masterProfile.projects.forEach(proj => {
        const card = document.createElement('div');
        card.className = 'dynamic-item-card';
        const techs = Array.isArray(proj.technologies) ? proj.technologies.map(t => `<span class="dynamic-badge">${escapeHtml(t)}</span>`).join('') : '';
        const achs = Array.isArray(proj.achievements) && proj.achievements.length > 0 ? `<ul class="dynamic-list">${proj.achievements.map(a => `<li>${escapeHtml(a)}</li>`).join('')}</ul>` : '';
        card.innerHTML = `
          <div class="dynamic-item-header">
            <span class="dynamic-item-title">${escapeHtml(proj.name || 'Project')}</span>
          </div>
          <div class="dynamic-item-date">${escapeHtml(proj.description || '')}</div>
          ${techs ? `<div class="dynamic-badges">${techs}</div>` : ''}
          ${achs}
        `;
        section.appendChild(card);
      });
      container.appendChild(section);
    }

    // 3. Education
    if (Array.isArray(masterProfile.education) && masterProfile.education.length > 0) {
      const section = document.createElement('div');
      section.innerHTML = `<div class="dynamic-section-title">🎓 Education</div>`;
      masterProfile.education.forEach(edu => {
        const card = document.createElement('div');
        card.className = 'dynamic-item-card';
        card.innerHTML = `
          <div class="dynamic-item-header">
            <span class="dynamic-item-title">${escapeHtml(edu.degree || 'Degree')} in ${escapeHtml(edu.field || '')}</span>
            <span class="dynamic-item-sub">${escapeHtml(edu.institution || 'University')}</span>
          </div>
          <div class="dynamic-item-date">Graduation: ${escapeHtml(edu.graduationYear || '')} | GPA: ${escapeHtml(edu.gpa || '')}</div>
        `;
        section.appendChild(card);
      });
      container.appendChild(section);
    }
  }

  function renderKnowledgeBank() {
    kbRulesList.innerHTML = '';
    const entries = Object.entries(knowledgeBank);
    if (entries.length === 0) {
      kbRulesList.innerHTML = '<p class="helper-text">No custom rules learned yet.</p>';
      return;
    }

    for (const [q, a] of entries) {
      const item = document.createElement('div');
      item.className = 'rule-item';
      item.innerHTML = `
        <div>
          <div class="rule-q">${escapeHtml(q)}</div>
          <div class="rule-a">${escapeHtml(a)}</div>
        </div>
        <button class="btn-del-rule" data-rule="${escapeHtml(q)}" title="Delete rule">✕</button>
      `;
      kbRulesList.appendChild(item);
    }

    // Attach delete listeners
    document.querySelectorAll('.btn-del-rule').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const rule = e.target.dataset.rule;
        delete knowledgeBank[rule];
        await chrome.storage.local.set({ knowledgeBank });
        renderKnowledgeBank();
        showToast('Rule deleted');
      });
    });
  }

  // ==========================================
  // 2. TAB MANAGEMENT & TOAST
  // ==========================================
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      tabPanes.forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.tab).classList.add('active');
    });
  });

  function showToast(msg) {
    const toast = document.getElementById('toast');
    document.getElementById('toast-message').innerText = msg;
    toast.classList.remove('hidden');
    setTimeout(() => toast.classList.add('hidden'), 2500);
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ==========================================
  // 3. SERVER HEARTBEATS
  // ==========================================
  async function pingServers() {
    // Check local LLM
    chrome.runtime.sendMessage({ action: 'CHECK_HEALTH' }, res => {
      if (chrome.runtime.lastError || !res || !res.online) {
        statusLlm.classList.remove('online');
        statusLlm.title = 'llama-server (8080) Offline - Using Fast Heuristic Fallback';
      } else {
        statusLlm.classList.add('online');
        statusLlm.title = 'llama-server (8080) Online & Ready';
      }
    });

    // Check Notion Bridge
    try {
      const bridgeRes = await fetch('http://localhost:1234/health', { method: 'GET' });
      if (bridgeRes.ok) {
        statusBridge.classList.add('online');
        statusBridge.title = 'Notion Sync Bridge (1234) Online';
      } else {
        statusBridge.classList.remove('online');
      }
    } catch (err) {
      statusBridge.classList.remove('online');
      statusBridge.title = 'Notion Bridge (1234) Offline';
    }
  }

  // ==========================================
  // 4. ACTION: RUN AI FIELD ANALYSIS
  // ==========================================
  btnAnalyze.addEventListener('click', async () => {
    btnAnalyze.innerHTML = '<span class="btn-icon">⏳</span><span class="btn-text">Scanning & Analyzing...</span>';
    btnAnalyze.disabled = true;

    try {
      const handleScanResult = (allFields, primaryMetadata, url) => {
        if (!allFields || allFields.length === 0) {
          btnAnalyze.innerHTML = '<span class="btn-icon">✨</span><span class="btn-text">Run AI Field Analysis</span>';
          btnAnalyze.disabled = false;
          showToast('No form fields detected on this page.');
          return;
        }

        const uniqueFieldsMap = new Map();
        for (const f of allFields) {
          uniqueFieldsMap.set(f.identifier, f);
        }
        currentFields = Array.from(uniqueFieldsMap.values());
        currentMetadata = primaryMetadata || { companyName: 'Unknown', position: 'Job Application', platform: 'Website', jobDescription: '', jobUrl: url };

        jobPlatform.innerText = currentMetadata.platform;
        jobCompany.innerText = currentMetadata.companyName;
        jobPosition.innerText = currentMetadata.position;
        jobOverview.style.display = 'block';

        chrome.runtime.sendMessage({
          action: 'ANALYZE_FIELDS',
          fields: currentFields,
          jobMetadata: currentMetadata,
          profile: masterProfile,
          knowledgeBank
        }, llmRes => {
          btnAnalyze.innerHTML = '<span class="btn-icon">✨</span><span class="btn-text">Run AI Field Analysis</span>';
          btnAnalyze.disabled = false;

          if (!llmRes || !llmRes.answers) {
            showToast('Analysis failed. Please check local server.');
            return;
          }

          currentAnswers = llmRes.answers;
          renderReviewDrawer();
          showToast(`Analyzed ${currentFields.length} fields (${llmRes.mode})`);
        });
      };

      if (isSidebarMode) {
        chrome.runtime.sendMessage({ action: 'SIDEBAR_SCAN_FORM' }, res => {
          if (res && res.success) {
            handleScanResult(res.fields, res.metadata, window.location.href);
          } else {
            btnAnalyze.innerHTML = '<span class="btn-icon">✨</span><span class="btn-text">Run AI Field Analysis</span>';
            btnAnalyze.disabled = false;
            showToast('Scan failed.');
          }
        });
        return;
      }

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) throw new Error('No active tab found');

      chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: () => window.__loopbackScanForm && window.__loopbackScanForm()
      }, async (frameResults) => {
        let allFields = [];
        let primaryMetadata = null;

        if (frameResults && frameResults.length > 0) {
          for (const res of frameResults) {
            if (res.result && res.result.fields && res.result.fields.length > 0) {
              allFields.push(...res.result.fields);
            }
            if (res.result && res.result.metadata) {
              if (res.frameId === 0 || !primaryMetadata) {
                const pos = res.result.metadata.position || '';
                if (!pos.toLowerCase().includes('recaptcha') && !pos.toLowerCase().includes('turnstile')) {
                  primaryMetadata = res.result.metadata;
                }
              }
            }
          }
        }

        if (allFields.length === 0) {
          await new Promise(resolve => {
            chrome.tabs.sendMessage(tab.id, { action: 'SCAN_FORM' }, response => {
              if (response && response.fields) {
                allFields = response.fields;
                primaryMetadata = response.metadata;
              }
              resolve();
            });
          });
        }

        handleScanResult(allFields, primaryMetadata, tab.url);
      });
    } catch (err) {
      btnAnalyze.innerHTML = '<span class="btn-icon">✨</span><span class="btn-text">Run AI Field Analysis</span>';
      btnAnalyze.disabled = false;
      showToast('Error: ' + err.message);
    }
  });

  // ==========================================
  // 5. RENDER REVIEW DRAWER
  // ==========================================
  function renderReviewDrawer() {
    fieldsCount.innerText = `${currentFields.length} fields detected`;
    fieldsList.innerHTML = '';

    const mappedFields = currentFields.filter(item => (currentAnswers[item.identifier] || '[NEED_INPUT]') !== '[NEED_INPUT]');
    const reviewFields = currentFields.filter(item => (currentAnswers[item.identifier] || '[NEED_INPUT]') === '[NEED_INPUT]');

    // 1. Mapped Group Card (Emerald)
    if (mappedFields.length > 0) {
      const mappedCard = document.createElement('div');
      mappedCard.className = 'mapped-group-card';
      
      let mappedHTML = `
        <div class="mapped-card-header">
          <span class="mapped-card-title">✓ Extracted & Mapped</span>
          <span class="mapped-badge">MAPPED</span>
        </div>
      `;

      mappedFields.forEach((item) => {
        const ans = currentAnswers[item.identifier];
        const label = escapeHtml(item.label || item.identifier || 'Field');
        mappedHTML += `
          <div class="mapped-row">
            <span class="mapped-row-label" title="${label}">${label}</span>
            <span class="mapped-row-val">${escapeHtml(ans)}</span>
            <input type="hidden" class="field-input" data-id="${escapeHtml(item.identifier)}" value="${escapeHtml(ans)}">
          </div>
        `;
      });

      mappedCard.innerHTML = mappedHTML;
      fieldsList.appendChild(mappedCard);
    }

    // 2. Review Cards (Orange)
    reviewFields.forEach((field, idx) => {
      const label = escapeHtml(field.label || field.identifier || 'Field ' + (idx + 1));
      const card = document.createElement('div');
      card.className = 'review-card';
      
      let cardHTML = `
        <div class="review-card-header">
          <span class="review-card-title">⚠️ ${label}</span>
          <span class="review-badge">REVIEW</span>
        </div>
        <p class="review-desc">Please review or select value for this field:</p>
      `;
      card.innerHTML = cardHTML;

      if (field.type === 'select-one' || field.type === 'select' || (field.options && field.options.length > 0)) {
        const select = document.createElement('select');
        select.className = 'field-input';
        select.dataset.id = field.identifier;
        const defaultOpt = document.createElement('option');
        defaultOpt.value = '';
        defaultOpt.text = 'Select option...';
        select.appendChild(defaultOpt);

        for (const opt of field.options) {
          const optionEl = document.createElement('option');
          optionEl.value = opt;
          optionEl.text = opt;
          select.appendChild(optionEl);
        }
        card.appendChild(select);
      } else {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'field-input';
        input.dataset.id = field.identifier;
        input.value = '';
        input.placeholder = 'Enter value manually...';
        card.appendChild(input);
      }

      fieldsList.appendChild(card);
    });

    // Bind input listeners to update currentAnswers state
    fieldsList.querySelectorAll('.field-input').forEach(input => {
      input.addEventListener('input', (e) => {
        const id = e.target.dataset.id;
        currentAnswers[id] = e.target.value;
      });
      input.addEventListener('change', (e) => {
        const id = e.target.dataset.id;
        currentAnswers[id] = e.target.value;
      });
    });

    reviewDrawer.style.display = 'block';
  }

  // ==========================================
  // 6. ACTION: CONFIRM & FILL LIVE FORM
  // ==========================================
  btnConfirmFill.addEventListener('click', async () => {
    // Collect edited values from inputs
    fieldsList.querySelectorAll('.field-input').forEach(input => {
      const id = input.dataset.id;
      currentAnswers[id] = input.value;
    });

    // Learn user corrections to Knowledge Bank if checked
    if (chkSaveKb.checked) {
      let learnedCount = 0;
      for (const field of currentFields) {
        if (!field.fastTrackCategory && currentAnswers[field.identifier] && currentAnswers[field.identifier] !== '[NEED_INPUT]') {
          // If label is clean and informative, save to KB
          if (field.label && field.label.length > 3 && field.label !== 'Untitled Field') {
            knowledgeBank[field.label] = currentAnswers[field.identifier];
            learnedCount++;
          }
        }
      }
      if (learnedCount > 0) {
        await chrome.storage.local.set({ knowledgeBank });
        renderKnowledgeBank();
      }
    }

    if (isSidebarMode) {
      chrome.runtime.sendMessage({
        action: 'SIDEBAR_FILL_FORM',
        fillData: currentAnswers
      }, response => {
        if (response && response.success) {
          showToast(`⚡ Populated ${response.filledCount} fields on webpage!`);
        } else {
          showToast('Failed to fill webpage fields.');
        }
      });
      return;
    }

    // Send FILL_FORM to active tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;

    chrome.tabs.sendMessage(tab.id, {
      action: 'FILL_FORM',
      fillData: currentAnswers
    }, response => {
      if (response && response.success) {
        showToast(`⚡ Populated ${response.filledCount} fields on webpage!`);
      } else {
        showToast('Failed to fill webpage fields.');
      }
    });
  });

  // ==========================================
  // 7. ACTION: SYNC TO NOTION
  // ==========================================
  btnSyncNotion.addEventListener('click', async () => {
    if (!currentMetadata) {
      showToast('No job metadata scraped yet. Run AI Analysis first.');
      return;
    }

    btnSyncNotion.innerHTML = '<span>⏳ Syncing to Notion...</span>';
    btnSyncNotion.disabled = true;

    try {
      const payload = {
        companyName: currentMetadata.companyName,
        jobUrl: currentMetadata.jobUrl,
        jobDescription: currentMetadata.jobDescription,
        platform: currentMetadata.platform,
        position: currentMetadata.position,
        outcome: 'Pending',
        applicationDate: new Date().toISOString().split('T')[0],
        notionToken,
        notionDbId
      };

      const res = await fetch('http://127.0.0.1:1234/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (data.success) {
        showToast(data.mock ? 'Recorded in Local Bridge (Mock Mode)' : '✅ Application synced to Notion Database!');
      } else {
        showToast('Sync error: ' + (data.error || 'Unknown error'));
      }
    } catch (err) {
      showToast('Bridge error: Ensure node server.js is running on port 1234.');
    } finally {
      btnSyncNotion.innerHTML = '<span>📌 Sync Application to Notion</span>';
      btnSyncNotion.disabled = false;
    }
  });

  // ==========================================
  // 8. ACTION: SAVE MASTER PROFILE
  // ==========================================
  btnSaveProfile.addEventListener('click', async () => {
    for (const [key, el] of Object.entries(profFields)) {
      if (el) masterProfile[key] = el.value.trim();
    }
    await chrome.storage.local.set({ profile: masterProfile });
    showToast('✅ Master Profile Saved!');
  });

  // ==========================================
  // 8.5 ACTION: 2-STEP LLM RESUME TOOLKIT
  // ==========================================
  if (btnCopyPrompt) {
    btnCopyPrompt.addEventListener('click', async () => {
      const promptText = `You are an expert technical recruiter and AI resume extractor. Analyze the attached (or pasted) resume document and extract EVERY SINGLE DETAIL into a comprehensive JSON object.

1. MUST include these core top-level keys (extract exact text if found, or concise summary):
{
  "fullName": "Full legal candidate name",
  "email": "Primary email address",
  "phone": "Phone number with area/country code",
  "linkedin": "Full LinkedIn URL",
  "github": "Full GitHub or portfolio URL",
  "yearsOfExperience": "Total professional experience (e.g., '5+ years')",
  "salaryExpectation": "Expected salary or target compensation",
  "noticePeriod": "Notice period or immediate availability",
  "sponsorship": "Either 'Yes' or 'No'",
  "summary": "Compelling executive professional summary of career and achievements",
  "skills": "Comprehensive comma-separated list of technical skills, tools, frameworks, languages"
}

2. IN ADDITION, autonomously extract all detailed career sections into structured top-level keys:
- "employmentHistory": Array of objects with { "company", "role", "location", "startDate", "endDate", "duration", "achievements": [...] }
- "education": Array of objects with { "institution", "degree", "field", "graduationYear", "gpa" }
- "projects": Array of objects with { "name", "description", "technologies", "link" }
- "certifications": Array of certifications or awards.
- Plus any other relevant sections found on the resume!

CRITICAL: Return ONLY raw, valid JSON without any conversational text or markdown code blocks.`;

      try {
        await navigator.clipboard.writeText(promptText);
        showToast('📋 Comprehensive prompt copied! Attach resume in LLM chat.');
      } catch (err) {
        showToast('Failed to copy to clipboard.');
      }
    });
  }

  if (btnApplyJson) {
    btnApplyJson.addEventListener('click', async () => {
      let content = llmJsonInput ? llmJsonInput.value.trim() : '';
      if (!content) {
        showToast('Please paste the JSON output from your LLM first.');
        return;
      }

      if (content.startsWith('```json')) content = content.replace(/^```json/, '').replace(/```$/, '').trim();
      else if (content.startsWith('```')) content = content.replace(/^```/, '').replace(/```$/, '').trim();

      try {
        const parsed = JSON.parse(content);
        for (const [key, val] of Object.entries(parsed)) {
          if (val !== undefined && val !== null) {
            masterProfile[key] = typeof val === 'string' ? val.trim() : val;
          }
        }
        populateProfileForm();
        await chrome.storage.local.set({ profile: masterProfile });
        if (llmJsonInput) llmJsonInput.value = '';
        showToast('✨ Master Profile & career history saved with 100% precision!');
      } catch (err) {
        showToast('⚠️ Invalid JSON pasted. Make sure to paste valid JSON.');
      }
    });
  }

  // ==========================================
  // 9. ACTION: ADD KNOWLEDGE BANK RULE
  // ==========================================
  btnAddKb.addEventListener('click', async () => {
    const q = kbQuestion.value.trim();
    const a = kbAnswer.value.trim();
    if (!q || !a) {
      showToast('Please enter both question and answer.');
      return;
    }
    knowledgeBank[q] = a;
    await chrome.storage.local.set({ knowledgeBank });
    kbQuestion.value = '';
    kbAnswer.value = '';
    renderKnowledgeBank();
    showToast('Rule added to Knowledge Bank!');
  });

  // ==========================================
  // 10. ACTION: STANDALONE JOB TRACKER
  // ==========================================
  const btnReGlean = document.getElementById('btn-re-glean');
  const btnTrackNotion = document.getElementById('btn-track-notion');

  function populateTrackerForm(meta) {
    if (!meta) return;
    const trackCompany = document.getElementById('track-company');
    const trackPosition = document.getElementById('track-position');
    const trackPlatform = document.getElementById('track-platform');
    const trackYoe = document.getElementById('track-yoe');
    const trackUrl = document.getElementById('track-url');
    const trackJd = document.getElementById('track-jd');
    const trackDate = document.getElementById('track-date');

    if (trackCompany && meta.companyName) trackCompany.value = meta.companyName;
    if (trackPosition && meta.position) trackPosition.value = meta.position;
    if (trackPlatform && meta.platform) {
      // Find matching option or set value
      Array.from(trackPlatform.options).forEach(opt => {
        if (opt.value.toLowerCase() === meta.platform.toLowerCase()) {
          trackPlatform.value = opt.value;
        }
      });
    }
    if (trackYoe && meta.yoeRequirements) trackYoe.value = meta.yoeRequirements;
    if (trackUrl && meta.jobUrl) trackUrl.value = meta.jobUrl;
    if (trackJd && meta.jobDescription) trackJd.value = meta.jobDescription;
    if (trackDate && !trackDate.value) {
      trackDate.value = new Date().toISOString().split('T')[0];
    }
  }

  function gleanJobDetails() {
    if (isSidebarMode) {
      chrome.runtime.sendMessage({ action: 'SIDEBAR_GLEAN_JOB' }, res => {
        if (res && res.success && res.metadata) {
          populateTrackerForm(res.metadata);
        }
      });
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      if (!tabs || !tabs[0] || tabs[0].url.startsWith('chrome://')) return;
      chrome.tabs.sendMessage(tabs[0].id, { action: 'GLEAN_JOB' }, { frameId: 0 }, res => {
        if (chrome.runtime.lastError || !res || !res.metadata) {
          // If no content script or error, try executing directly on frame 0
          chrome.scripting.executeScript({
            target: { tabId: tabs[0].id, frameIds: [0] },
            func: () => typeof window.__loopbackGleanJob === 'function' ? window.__loopbackGleanJob() : null
          }, results => {
            if (results && results[0] && results[0].result) {
              populateTrackerForm(results[0].result);
            }
          });
        } else {
          populateTrackerForm(res.metadata);
        }
      });
    });
  }

  if (btnReGlean) {
    btnReGlean.addEventListener('click', () => {
      gleanJobDetails();
      showToast('🔄 Re-gleaned job details from webpage!');
    });
  }

  if (btnTrackNotion) {
    btnTrackNotion.addEventListener('click', async () => {
      const companyName = document.getElementById('track-company')?.value?.trim() || 'Unknown Company';
      const position = document.getElementById('track-position')?.value?.trim() || 'Untitled Position';
      const platform = document.getElementById('track-platform')?.value || 'Linkedin';
      const outcome = document.getElementById('track-outcome')?.value || 'Pending';
      const applicationDate = document.getElementById('track-date')?.value || new Date().toISOString().split('T')[0];
      const jobUrl = document.getElementById('track-url')?.value?.trim() || '';
      const yoeRequirements = document.getElementById('track-yoe')?.value?.trim() || '';
      const jobDescription = document.getElementById('track-jd')?.value?.trim() || '';

      btnTrackNotion.disabled = true;
      btnTrackNotion.innerHTML = `<span class="btn-icon">⏳</span><span class="btn-text">Syncing to Notion...</span>`;

      try {
        const storageData = await chrome.storage.local.get(['notionToken', 'notionDbId']);
        const payload = {
          companyName,
          position,
          platform,
          outcome,
          applicationDate,
          jobUrl,
          yoeRequirements,
          jobDescription,
          notionToken: storageData.notionToken || '',
          notionDbId: storageData.notionDbId || ''
        };

        const response = await fetch('http://127.0.0.1:1234/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        const data = await response.json();
        if (data.success) {
          if (data.mock) {
            showToast('📌 Recorded locally! (Configure NOTION_TOKEN in ⚙️ Settings to sync to live database)');
          } else {
            showToast('✅ Job tracked to Notion Database successfully!');
          }
        } else {
          showToast(`❌ Sync error: ${data.error || 'Unknown error'}`);
        }
      } catch (err) {
        showToast('❌ Failed to reach Notion Sync Bridge (localhost:1234)');
        console.error(err);
      } finally {
        btnTrackNotion.disabled = false;
        btnTrackNotion.innerHTML = `<span class="btn-icon">📌</span><span class="btn-text">Track Job to Notion</span>`;
      }
    });
  }

  const btnSettingsToggle = document.getElementById('btn-settings-toggle');
  const btnCloseSettings = document.getElementById('btn-close-settings');
  const btnSaveSettings = document.getElementById('btn-save-settings');
  const settingsPanel = document.getElementById('settings-panel');

  if (btnSettingsToggle && settingsPanel) {
    btnSettingsToggle.addEventListener('click', () => {
      settingsPanel.style.display = settingsPanel.style.display === 'none' ? 'block' : 'none';
    });
  }
  if (btnCloseSettings && settingsPanel) {
    btnCloseSettings.addEventListener('click', () => {
      settingsPanel.style.display = 'none';
    });
  }
  if (btnSaveSettings) {
    btnSaveSettings.addEventListener('click', async () => {
      const tokenVal = document.getElementById('setting-notion-token')?.value?.trim() || '';
      const dbVal = document.getElementById('setting-notion-db')?.value?.trim() || '';
      notionToken = tokenVal;
      notionDbId = dbVal;
      await chrome.storage.local.set({ notionToken, notionDbId });
      btnSaveSettings.disabled = true;
      btnSaveSettings.innerText = '⏳ Testing...';
      try {
        const res = await fetch('http://127.0.0.1:1234/api/config-test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ notionToken, notionDbId })
        });
        const data = await res.json();
        if (data.success) {
          showToast('✅ Saved & Connected: ' + data.message);
          setTimeout(() => { if (settingsPanel) settingsPanel.style.display = 'none'; }, 1500);
        } else {
          showToast('⚠️ Saved, but test failed: ' + (data.error || 'Check Token/DB ID'));
        }
      } catch (e) {
        showToast('📌 Saved locally! (Start local bridge on port 1234 to verify live connection)');
        setTimeout(() => { if (settingsPanel) settingsPanel.style.display = 'none'; }, 1500);
      } finally {
        btnSaveSettings.disabled = false;
        btnSaveSettings.innerText = 'Save & Test Connection';
      }
    });
  }

  // Initial load
  await loadStorage();
  await pingServers();
  gleanJobDetails();
});
