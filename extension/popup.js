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

  // ==========================================
  // 1. STORAGE LOAD & INITIALIZATION
  // ==========================================
  async function loadStorage() {
    const data = await chrome.storage.local.get(['profile', 'knowledgeBank']);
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
      if (el && masterProfile[key]) el.value = masterProfile[key];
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
        applicationDate: new Date().toISOString().split('T')[0]
      };

      const res = await fetch('http://localhost:1234/api/sync', {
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

  // Initial load
  await loadStorage();
  await pingServers();
});
