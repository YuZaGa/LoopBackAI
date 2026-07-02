/**
 * LoopBack AI Job Autofiller & Tracker - Service Worker (background.js)
 * Coordinates communication with local llama-server running on port 8080.
 * Constructs strict zero-temperature JSON prompts and enforces [NEED_INPUT] fallbacks.
 */

const LLM_API_URL = 'http://127.0.0.1:8080/v1/chat/completions';

/**
 * Pings the local LLM server to verify health status.
 */
async function checkLlamaServerHealth() {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);
    
    // Check models endpoint or root
    const response = await fetch('http://127.0.0.1:8080/v1/models', {
      method: 'GET',
      signal: controller.signal
    }).catch(async () => {
      return await fetch(LLM_API_URL, {
        method: 'OPTIONS',
        signal: controller.signal
      });
    });

    clearTimeout(timeout);
    return response && (response.status === 200 || response.status === 204 || response.status === 405);
  } catch (error) {
    return false;
  }
}

/**
 * Fallback local heuristic filler if llama-server is currently turned off.
 */
function heuristicFill(fields, profile, knowledgeBank) {
  const results = {};

  for (const field of fields) {
    // Check if there is an exact knowledge bank match for this label
    const kbKey = Object.keys(knowledgeBank || {}).find(
      k => k.toLowerCase().trim() === field.label.toLowerCase().trim()
    );
    if (kbKey) {
      results[field.identifier] = knowledgeBank[kbKey];
      continue;
    }

    const lower = `${field.label} ${field.name} ${field.id}`.toLowerCase();

    if (field.fastTrackCategory) {
      // Handle fast track fields from profile
      if (field.fastTrackCategory === 'firstName') results[field.identifier] = profile.firstName || profile.fullName?.split(' ')[0] || '';
      else if (field.fastTrackCategory === 'lastName') results[field.identifier] = profile.lastName || profile.fullName?.split(' ').slice(1).join(' ') || '';
      else if (field.fastTrackCategory === 'fullName') results[field.identifier] = profile.fullName || '';
      else if (field.fastTrackCategory === 'email') results[field.identifier] = profile.email || '';
      else if (field.fastTrackCategory === 'phone') results[field.identifier] = profile.phone || '';
      else if (field.fastTrackCategory === 'linkedin') results[field.identifier] = profile.linkedin || '';
      else if (field.fastTrackCategory === 'github') results[field.identifier] = profile.github || profile.portfolio || '';
    } else if (lower.includes('summary') || lower.includes('about you') || lower.includes('cover letter')) {
      results[field.identifier] = profile.summary || '[NEED_INPUT]';
    } else if (lower.includes('experience') || lower.includes('years')) {
      results[field.identifier] = profile.yearsOfExperience || '[NEED_INPUT]';
    } else if (lower.includes('relocate') || lower.includes('relocation')) {
      results[field.identifier] = profile.relocate || '[NEED_INPUT]';
    } else if (lower.includes('sponsorship') || lower.includes('visa')) {
      results[field.identifier] = profile.sponsorship || '[NEED_INPUT]';
    } else if (lower.includes('start date') || lower.includes('notice period') || lower.includes('when can you start')) {
      results[field.identifier] = profile.noticePeriod || 'Immediately';
    } else if (lower.includes('salary') || lower.includes('compensation')) {
      results[field.identifier] = profile.salaryExpectation || '[NEED_INPUT]';
    } else {
      results[field.identifier] = '[NEED_INPUT]';
    }
  }

  return results;
}

/**
 * Sends questions and profile context to local llama-server.
 */
async function analyzeFieldsWithLLM(fields, jobMetadata, profile, knowledgeBank) {
  // Filter only non-fast-track fields or empty fields for the LLM to analyze
  const fieldsToAnalyze = fields.map(f => ({
    identifier: f.identifier,
    label: f.label,
    placeholder: f.placeholder,
    type: f.type,
    options: f.options
  }));

  const systemPrompt = `You are LoopBack AI, a private local job application assistant.
Your task is to analyze form questions and answer them strictly based on the provided Master Resume Profile and Knowledge Bank.

CRITICAL CONSTRAINTS:
1. You MUST respond with a valid, raw JSON object where the keys are the field "identifier" strings and the values are the answered strings.
2. If you cannot answer a question with 100% confidence from the provided profile/knowledge bank, you MUST output the exact fallback token "[NEED_INPUT]" as the value.
3. For select/dropdown fields with provided "options", choose the exact matching option string.
4. Do NOT output markdown formatting like \`\`\`json. Output ONLY raw JSON.`;

  const userPrompt = `=== MASTER RESUME PROFILE ===
${JSON.stringify(profile, null, 2)}

=== KNOWLEDGE BANK (LEARNED OVERRIDES) ===
${JSON.stringify(knowledgeBank || {}, null, 2)}

=== JOB CONTEXT ===
Company: ${jobMetadata.companyName}
Position: ${jobMetadata.position}
Description snippet: ${jobMetadata.jobDescription.slice(0, 1000)}

=== FORM FIELDS TO ANSWER ===
${JSON.stringify(fieldsToAnalyze, null, 2)}

Return ONLY a JSON object: {"identifier_1": "answer_1", "identifier_2": "[NEED_INPUT]"}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);

  let response;
  try {
    response = await fetch(LLM_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.0,
        max_tokens: 1500,
        stream: false
      }),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }

  if (!response || !response.ok) {
    throw new Error(`LLM server returned HTTP status ${response ? response.status : 'timeout/error'}`);
  }

  const data = await response.json();
  const msg = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message : {};
  let content = ((msg.content || '') + '\n' + (msg.reasoning_content || '')).trim();

  // Strip chain of thought reasoning blocks like <think>...</think>
  content = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  // Clean markdown fences if model hallucinated them despite prompt
  if (content.startsWith('```json')) {
    content = content.replace(/^```json/, '').replace(/```$/, '').trim();
  } else if (content.startsWith('```')) {
    content = content.replace(/^```/, '').replace(/```$/, '').trim();
  }

  const jsonMatch = content.match(/(\{[\s\S]*?\})/g);
  if (jsonMatch) {
    for (let i = jsonMatch.length - 1; i >= 0; i--) {
      try {
        const parsed = JSON.parse(jsonMatch[i]);
        return parsed;
      } catch (e) {}
    }
  }

  try {
    const parsed = JSON.parse(content);
    return parsed;
  } catch (err) {
    console.error('⚠️ Failed to parse JSON from LLM:', content);
    throw new Error('LLM did not output valid JSON');
  }
}

// Message Listener
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'CHECK_HEALTH') {
    checkLlamaServerHealth().then(isOnline => {
      sendResponse({ online: isOnline });
    });
    return true;
  }

  if (request.action === 'ANALYZE_FIELDS') {
    const { fields, jobMetadata, profile, knowledgeBank } = request;

    checkLlamaServerHealth().then(async isOnline => {
      if (!isOnline) {
        console.log('⚠️ Local llama-server not responding. Using heuristic fallback engine.');
        const answers = heuristicFill(fields, profile, knowledgeBank);
        sendResponse({ success: true, answers, mode: 'heuristic' });
      } else {
        try {
          // First fill fast-track via heuristics so LLM doesn't waste tokens
          const initialAnswers = heuristicFill(fields, profile, knowledgeBank);
          
          // Send remaining [NEED_INPUT] fields to local LLM
          const complexFields = fields.filter(f => initialAnswers[f.identifier] === '[NEED_INPUT]');
          
          if (complexFields.length > 0) {
            const llmAnswers = await analyzeFieldsWithLLM(complexFields, jobMetadata, profile, knowledgeBank);
            Object.assign(initialAnswers, llmAnswers);
          }

          sendResponse({ success: true, answers: initialAnswers, mode: 'ai' });
        } catch (err) {
          console.error('❌ LLM analysis error:', err);
          const answers = heuristicFill(fields, profile, knowledgeBank);
          sendResponse({ success: true, answers, mode: 'heuristic_fallback', error: err.message });
        }
      }
    });

    return true; // Keep message channel open for async sendResponse
  }

  if (request.action === 'SIDEBAR_SCAN_FORM') {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const targetTabId = sender.tab ? sender.tab.id : (tabs && tabs[0] ? tabs[0].id : null);
      if (!targetTabId) {
        sendResponse({ error: 'No target tab found' });
        return;
      }

      chrome.scripting.executeScript({
        target: { tabId: targetTabId, allFrames: true },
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

        sendResponse({ success: true, fields: allFields, metadata: primaryMetadata, tabId: targetTabId });
      });
    });
    return true;
  }

  if (request.action === 'SIDEBAR_FILL_FORM') {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const targetTabId = sender.tab ? sender.tab.id : (tabs && tabs[0] ? tabs[0].id : null);
      if (!targetTabId) {
        sendResponse({ success: false });
        return;
      }
      chrome.tabs.sendMessage(targetTabId, {
        action: 'FILL_FORM',
        fillData: request.fillData
      }, response => {
        sendResponse(response || { success: false });
      });
    });
    return true;
  }

  if (request.action === 'SIDEBAR_GLEAN_JOB') {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const targetTabId = sender.tab ? sender.tab.id : (tabs && tabs[0] ? tabs[0].id : null);
      if (!targetTabId) {
        sendResponse({ success: false });
        return;
      }
      chrome.tabs.sendMessage(targetTabId, { action: 'GLEAN_JOB' }, { frameId: 0 }, response => {
        if (chrome.runtime.lastError || !response || !response.metadata) {
          chrome.scripting.executeScript({
            target: { tabId: targetTabId, frameIds: [0] },
            func: () => typeof window.__loopbackGleanJob === 'function' ? window.__loopbackGleanJob() : null
          }, results => {
            if (results && results[0] && results[0].result) {
              sendResponse({ success: true, metadata: results[0].result });
            } else {
              sendResponse({ success: false });
            }
          });
        } else {
          sendResponse({ success: true, metadata: response.metadata });
        }
      });
    });
    return true;
  }

});
