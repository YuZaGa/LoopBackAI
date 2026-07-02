/**
 * LoopBack AI Job Autofiller & Tracker - Content Script
 * Scans DOM (including Shadow DOM and iframes), highlights drop zones, scrapes job info,
 * and performs React/Vue event spoofed DOM injection.
 */

(function () {
  console.log('🚀 [LoopBack AI] Content script initialized on:', window.location.href);

  // ==========================================
  // 1. SHADOW DOM RECURSIVE SCANNER
  // ==========================================
  /**
   * Recursively traverses DOM nodes including shadow roots inside custom web components.
   * @param {Node} root - Root node to start traversal
   * @param {Function} predicate - Filter function returning true for target elements
   * @returns {Array<HTMLElement>}
   */
  function scanDOMRecursively(root = document, predicate = () => true) {
    const results = [];
    const elements = root.querySelectorAll ? root.querySelectorAll('*') : [];

    for (const el of elements) {
      if (predicate(el)) {
        results.push(el);
      }
      // Check for closed/open Shadow Root
      if (el.shadowRoot) {
        results.push(...scanDOMRecursively(el.shadowRoot, predicate));
      }
    }
    return results;
  }


  // ==========================================
  // 3. EVENT SPOOFING (REACT / VUE BYPASS)
  // ==========================================
  /**
   * Sets value on input/textarea/select while bypassing React 16+ synthetic event blockers.
   * Dispatches focus, input, change, and blur bubbling events.
   */
  function triggerInputEvents(element, value) {
    if (!element) return;

    element.focus();

    // Store old value
    const previousValue = element.value;

    // React overrides prototype setter. We call native prototype setter directly.
    const prototype = Object.getPrototypeOf(element);
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');

    if (descriptor && descriptor.set) {
      descriptor.set.call(element, value);
    } else {
      element.value = value;
    }

    // React 16+ tracks input state on `_valueTracker`
    if (element._valueTracker) {
      element._valueTracker.setValue(previousValue);
    }

    // Dispatch native bubbling events
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    element.dispatchEvent(new Event('blur', { bubbles: true }));

    element.classList.add('loopback-autofilled-input');
  }

  // ==========================================
  // 4. FAST-TRACK FILTER REGEX
  // ==========================================
  const FAST_TRACK_PATTERNS = {
    fullName: /(first.*name|last.*name|full.*name|^name$|applicant.*name|your.*name)/i,
    firstName: /(first.*name|given.*name|^fname$)/i,
    lastName: /(last.*name|family.*name|surname|^lname$)/i,
    email: /(email|e-mail|^mail$|user.*id)/i,
    phone: /(phone|mobile|cell|telephone|contact.*number|^tel$)/i,
    linkedin: /(linkedin|linked-in|profile.*url|social.*link)/i,
    github: /(github|git.*repo|portfolio|website|personal.*site)/i
  };

  /**
   * Finds associated label or placeholder text for a form field.
   */
  function getFieldMetadata(element) {
    const id = element.id || '';
    const name = element.name || '';
    const placeholder = element.placeholder || element.getAttribute('placeholder') || '';
    const type = element.type || element.getAttribute('role') || element.tagName.toLowerCase();
    
    // Look for explicit label
    let labelText = '';
    if (id) {
      const label = document.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (label) labelText = label.innerText.trim();
    }
    // Check enclosing label or LinkedIn Easy Apply label container
    if (!labelText) {
      const parentLabel = element.closest('label, .fb-dash-form-element, .artdeco-text-input--container, .jobs-easy-apply-form-element');
      if (parentLabel) {
        const labelSpan = parentLabel.querySelector('label, span[class*="label"], legend, h3, h4');
        if (labelSpan && labelSpan !== element) {
          labelText = labelSpan.innerText.trim();
        } else {
          labelText = parentLabel.innerText.trim().split('\n')[0];
        }
      }
    }
    // Check aria-label or preceding text/span
    if (!labelText) {
      labelText = element.getAttribute('aria-label') || '';
    }
    if (!labelText && element.parentElement) {
      const precedingSpan = element.parentElement.querySelector('span, p, h4, legend');
      if (precedingSpan && precedingSpan !== element) {
        labelText = precedingSpan.innerText.trim();
      }
    }

    const combinedText = `${labelText} ${name} ${id} ${placeholder}`.trim();

    // Check fast track match
    let fastTrackCategory = null;
    if (FAST_TRACK_PATTERNS.firstName.test(combinedText)) fastTrackCategory = 'firstName';
    else if (FAST_TRACK_PATTERNS.lastName.test(combinedText)) fastTrackCategory = 'lastName';
    else if (FAST_TRACK_PATTERNS.fullName.test(combinedText)) fastTrackCategory = 'fullName';
    else if (FAST_TRACK_PATTERNS.email.test(combinedText)) fastTrackCategory = 'email';
    else if (FAST_TRACK_PATTERNS.phone.test(combinedText)) fastTrackCategory = 'phone';
    else if (FAST_TRACK_PATTERNS.linkedin.test(combinedText)) fastTrackCategory = 'linkedin';
    else if (FAST_TRACK_PATTERNS.github.test(combinedText)) fastTrackCategory = 'github';

    // Generate unique identifier for this DOM node
    const fieldIdentifier = id || name || `field_${Math.random().toString(36).substring(2, 9)}`;

    return {
      identifier: fieldIdentifier,
      id,
      name,
      label: labelText || name || placeholder || 'Untitled Field',
      placeholder,
      type,
      currentValue: element.value || element.innerText || '',
      fastTrackCategory,
      isRequired: element.required || element.getAttribute('aria-required') === 'true' || combinedText.includes('*'),
      options: type === 'select-one' || type === 'select'
        ? Array.from(element.options || []).map(o => o.text.trim())
        : []
    };
  }

  /**
   * Scans all form fields on the page including modals and ARIA widgets.
   */
  function scanFormFields() {
    // Abort if running inside captcha, ads, or tracking iframes
    const currentUrl = window.location.href.toLowerCase();
    if (currentUrl.includes('recaptcha') || currentUrl.includes('turnstile') || currentUrl.includes('hcaptcha') || currentUrl.includes('doubleclick') || currentUrl.includes('googleads')) {
      return [];
    }

    const rawElements = scanDOMRecursively(
      document,
      el => {
        const tag = el.tagName;
        const role = el.getAttribute('role');
        const isStandardInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
        const isAriaInput = ['textbox', 'combobox', 'spinbutton', 'listbox'].includes(role) || el.getAttribute('contenteditable') === 'true';
        
        if (!isStandardInput && !isAriaInput) return false;
        if (isStandardInput && ['hidden', 'submit', 'button', 'reset', 'file', 'image'].includes(el.type)) return false;
        
        // Skip hidden captcha response inputs or ad inputs
        const idName = `${el.id || ''} ${el.name || ''} ${el.className || ''}`.toLowerCase();
        if (idName.includes('recaptcha') || idName.includes('turnstile') || idName.includes('h-captcha') || idName.includes('cf-turnstile')) return false;

        // Don't skip if inside modal even if visually hidden by styling quirks
        const style = window.getComputedStyle(el);
        if (style.display === 'none' && !el.closest('.jobs-easy-apply-modal, [role="dialog"], .modal')) return false;
        
        return true;
      }
    );

    const fields = [];
    const seenIdentifiers = new Set();
    const processedRadioGroups = new Set();

    for (const el of rawElements) {
      // Special handling for radio groups so we present 1 field with options instead of N boolean fields
      if (el.tagName === 'INPUT' && (el.type === 'radio' || el.type === 'checkbox')) {
        const groupName = el.name || el.closest('fieldset, .fb-dash-form-element')?.className;
        if (groupName && processedRadioGroups.has(groupName)) continue;
        if (groupName) processedRadioGroups.add(groupName);

        const container = el.closest('fieldset, .fb-dash-form-element, .jobs-easy-apply-form-element') || el.parentElement;
        const groupLabelEl = container.querySelector('legend, span[class*="label"], h3, h4, p') || el;
        const labelText = groupLabelEl.innerText ? groupLabelEl.innerText.trim().split('\n')[0] : 'Choice Question';
        
        // Collect all options in this group
        const radioInputs = container.querySelectorAll('input[type="radio"], input[type="checkbox"]');
        const options = [];
        radioInputs.forEach(r => {
          const rLabel = container.querySelector(`label[for="${CSS.escape(r.id)}"]`) || r.parentElement;
          if (rLabel) options.push(rLabel.innerText.trim());
          else if (r.value) options.push(r.value);
        });

        const uniqueId = el.name || el.id || `radio_${Math.random().toString(36).substring(2, 9)}`;
        seenIdentifiers.add(uniqueId);
        el.dataset.loopbackId = uniqueId;

        fields.push({
          identifier: uniqueId,
          id: el.id,
          name: el.name,
          label: labelText,
          placeholder: '',
          type: 'select',
          currentValue: '',
          fastTrackCategory: null,
          isRequired: el.required,
          options: options.length > 0 ? options : ['Yes', 'No']
        });
        continue;
      }

      const meta = getFieldMetadata(el);
      let uniqueId = meta.identifier;
      let counter = 1;
      while (seenIdentifiers.has(uniqueId)) {
        uniqueId = `${meta.identifier}_${counter++}`;
      }
      meta.identifier = uniqueId;
      seenIdentifiers.add(uniqueId);
      
      el.dataset.loopbackId = uniqueId;
      fields.push(meta);
    }

    return fields;
  }

  // Expose globally so extension can scan across all iframe frames
  window.__loopbackScanForm = function() {
    return {
      fields: scanFormFields(),
      metadata: scrapeJobMetadata()
    };
  };

  window.__loopbackFillForm = function(fillData) {
    let filledCount = 0;
    for (const [uniqueId, value] of Object.entries(fillData)) {
      if (value === undefined || value === null || value === '' || value === '[NEED_INPUT]') continue;
      const targetElements = scanDOMRecursively(
        document,
        el => el.dataset.loopbackId === uniqueId || el.id === uniqueId || el.name === uniqueId
      );
      if (targetElements.length > 0) {
        const el = targetElements[0];
        if (el.tagName === 'SELECT') {
          const options = Array.from(el.options);
          const matchedOpt = options.find(o => 
            o.text.toLowerCase().includes(String(value).toLowerCase()) ||
            o.value.toLowerCase() === String(value).toLowerCase()
          );
          if (matchedOpt) {
            el.value = matchedOpt.value;
            triggerInputEvents(el, matchedOpt.value);
            filledCount++;
          }
        } else {
          triggerInputEvents(el, value);
          filledCount++;
        }
      }
    }
    return filledCount;
  };

  // ==========================================
  // 5. JOB DESCRIPTION & METADATA SCRAPER
  // ==========================================
  /**
   * Extracts Company Name, Job Title/Position, Platform, YOE requirements, and clean JD text.
   */
  function scrapeJobMetadata() {
    // Only scrape from the top-level window, NEVER from tracking pixels or sub-iframes (like li.protechts.net)
    if (window !== window.top) {
      return null;
    }

    const url = window.location.href;
    const lowerUrl = url.toLowerCase();
    if (lowerUrl.includes('recaptcha') || lowerUrl.includes('turnstile') || lowerUrl.includes('hcaptcha') || lowerUrl.includes('protechts')) {
      return null;
    }
    
    // Detect platform
    let platform = 'Website';
    if (url.includes('linkedin.com')) platform = 'Linkedin';
    else if (url.includes('greenhouse.io')) platform = 'Greenhouse';
    else if (url.includes('lever.co')) platform = 'Lever';
    else if (url.includes('workday.com')) platform = 'Workday';
    else if (url.includes('ashbyhq.com')) platform = 'Ashby';
    else if (url.includes('smartrecruiters.com')) platform = 'Website';

    let companyName = '';
    let position = '';
    let jdText = '';
    let yoeRequirements = '';

    // 1. Check Schema.org JSON-LD first (Highest Accuracy when present)
    try {
      const scripts = document.querySelectorAll('script[type="application/ld+json"]');
      for (const s of scripts) {
        if (!s.innerText) continue;
        const json = JSON.parse(s.innerText);
        const items = Array.isArray(json) ? json : (json['@graph'] ? json['@graph'] : [json]);
        for (const item of items) {
          if (item['@type'] === 'JobPosting') {
            if (item.title && !position) position = item.title.trim();
            if (item.hiringOrganization && item.hiringOrganization.name && !companyName) {
              companyName = item.hiringOrganization.name.trim();
            }
            if (item.description && !jdText) {
              const tempDiv = document.createElement('div');
              tempDiv.innerHTML = item.description
                .replace(/<\/(p|div|section|article|h[1-6]|li)>/gi, '\n\n')
                .replace(/<br\s*[\/]?>/gi, '\n')
                .replace(/<li>/gi, '• ');
              jdText = tempDiv.innerText.trim();
            }
            if (item.experienceRequirements) {
              const exp = typeof item.experienceRequirements === 'string'
                ? item.experienceRequirements
                : (item.experienceRequirements.monthsOfExperience ? `${Math.round(item.experienceRequirements.monthsOfExperience/12)}+` : '');
              if (exp) yoeRequirements = exp;
            }
          }
        }
      }
    } catch (e) {
      console.warn('JSON-LD parse warning:', e);
    }

    // 2. Extract Position if still missing (Broad selectors + Fallbacks)
    if (!position) {
      const posSelectors = [
        '.job-details-jobs-unified-top-card__job-title', '.top-card-layout__title',
        'h1', 'h2.posting-headline', 'h1[class*="title"]', 'h2[class*="title"]'
      ];
      for (const sel of posSelectors) {
        const el = document.querySelector(sel);
        if (el && el.innerText.trim()) {
          position = el.innerText.trim();
          break;
        }
      }
    }
    if (!position) {
      position = document.title.split(/[-|–]/)[0].trim();
    }

    // 3. Extract Company Name if still missing (Broad selectors + Platform selectors)
    if (!companyName) {
      const companySelectors = [
        '.job-details-jobs-unified-top-card__company-name a', '.job-details-jobs-unified-top-card__company-name',
        '.topcard__org-name-link', '.top-card-layout__first-subline .topcard__flavor--black-link',
        '.company-name', '.main-header .logo', 'a[class*="company"]', 'span[class*="company"]', 'div[class*="company"]',
        '[data-automation-id="company"]', '._companyName_', 'meta[property="og:site_name"]'
      ];
      for (const sel of companySelectors) {
        const el = document.querySelector(sel);
        if (el) {
          const val = el.getAttribute('content') || el.innerText || '';
          const cleaned = val.replace(/^at\s+/i, '').replace(/logo/i, '').trim();
          if (cleaned && cleaned !== 'LinkedIn' && cleaned !== 'Greenhouse' && cleaned !== 'Lever') {
            companyName = cleaned;
            break;
          }
        }
      }
    }
    if (!companyName && document.title.includes(' at ')) {
      const parts = document.title.split(' at ');
      companyName = parts[parts.length - 1].split(/[-|–|\|]/)[0].trim();
    }
    if (!companyName && document.title.includes(' - ')) {
      const parts = document.title.split(' - ');
      if (parts.length >= 2) {
        if (parts[0].toLowerCase().includes(position.toLowerCase().slice(0, 8))) {
          companyName = parts[1].trim();
        } else {
          companyName = parts[0].trim();
        }
      }
    }
    if (!companyName) {
      companyName = window.location.hostname.replace('www.', '').split('.')[0].toUpperCase();
    }

    // 4. Extract Job Description text if still missing
    if (!jdText) {
      const jdSelectors = [
        '.jobs-description__content', 'article.jobs-description-content__text',
        '#job-description', '.jobs-description-content', '#content',
        '.section-wrapper.page-full-width', '._jobDescription_',
        'div[class*="description"]', 'section[class*="description"]',
        'div[class*="job-detail"]'
      ];
      for (const sel of jdSelectors) {
        const el = document.querySelector(sel);
        if (el && el.innerText.trim().length > 100) {
          jdText = el.innerText.trim();
          break;
        }
      }
      if (!jdText) {
        jdText = document.body.innerText || '';
      }
    }

    // Clean formatting while preserving paragraph line breaks
    const cleanedJd = jdText
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]+/g, ' ')
      .trim()
      .slice(0, 15000);

    // 5. Multi-Pattern & Word-Number YOE extraction
    if (!yoeRequirements) {
      const rawText = cleanedJd + ' ' + (document.body ? document.body.innerText : '');
      // Convert common word numbers so regex finds written numbers like "three to five years" or "four plus years"
      const normalizedText = rawText
        .replace(/\bone\b/gi, '1')
        .replace(/\btwo\b/gi, '2')
        .replace(/\bthree\b/gi, '3')
        .replace(/\bfour\b/gi, '4')
        .replace(/\bfive\b/gi, '5')
        .replace(/\bsix\b/gi, '6')
        .replace(/\bseven\b/gi, '7')
        .replace(/\beight\b/gi, '8')
        .replace(/\bnine\b/gi, '9')
        .replace(/\bten\b/gi, '10')
        .replace(/\bplus\b/gi, '+');

      const patterns = [
        /\b(?:minimum requirement of|minimum of|at least|requires?|requiring|typically reflects)\s+(\d+(?:\.\d+)?(?:\s*(?:-|to)\s*\d+(?:\.\d+)?)?\+?)\s*(?:years?|yrs?)/i,
        /\b(\d+(?:\.\d+)?\s*(?:-|to)\s*\d+(?:\.\d+)?\+?)\s*(?:years?|yrs?)(?:\s+of)?(?:\s+(?:post-graduate|relevant|professional|commercial|software|industry|work|hands-on|engineering|technical|direct|progressive))*\s*(?:experience|exp|background)/i,
        /\b(\d+(?:\.\d+)?\+?)\s*(?:years?|yrs?)(?:\s+of)?(?:\s+(?:post-graduate|relevant|professional|commercial|software|industry|work|hands-on|engineering|technical|direct|progressive))*\s*(?:experience|exp|background)/i,
        /(?:experience|exp|qualifications)[:\s]+(\d+(?:\.\d+)?(?:\s*(?:-|to)\s*\d+(?:\.\d+)?)?\+?\s*(?:years?|yrs?))/i,
        /\b(\d+(?:\.\d+)?(?:\s*(?:-|to)\s*\d+(?:\.\d+)?)?\+?)\s*(?:years?|yrs?)\b/i
      ];
      for (const pat of patterns) {
        let matchResult;
        const regex = new RegExp(pat.source, pat.flags + (pat.flags.includes('g') ? '' : 'g'));
        while ((matchResult = regex.exec(normalizedText)) !== null) {
          if (matchResult[1]) {
            const numVal = parseFloat(matchResult[1]);
            // Ignore large numbers > 30 (e.g. 160 years of company experience or 50 years history)
            if (!isNaN(numVal) && numVal > 30) {
              continue;
            }
            yoeRequirements = matchResult[1].replace(/\s+/g, '').trim();
            break;
          }
        }
        if (yoeRequirements) break;
      }
    }

    return {
      companyName,
      position,
      platform,
      jobUrl: window.location.href,
      yoeRequirements,
      jobDescription: cleanedJd
    };
  }

  window.__loopbackGleanJob = function() {
    return scrapeJobMetadata();
  };

  // ==========================================
  // 6. CHROME MESSAGE LISTENER
  // ==========================================
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'GLEAN_JOB') {
      if (window !== window.top) {
        return false;
      }
      const metadata = scrapeJobMetadata();
      sendResponse({ success: true, metadata });
      return true;
    }

    if (request.action === 'SCAN_FORM') {
      const fields = scanFormFields();
      const metadata = scrapeJobMetadata();
      sendResponse({ success: true, fields, metadata });
      return true;
    }

    if (request.action === 'FILL_FORM') {
      const { fillData } = request; // Object mapping { identifier: value }
      let filledCount = 0;

      // Iterate over filled data and trigger event spoofing
      for (const [uniqueId, value] of Object.entries(fillData)) {
        if (value === undefined || value === null || value === '' || value === '[NEED_INPUT]') continue;

        // Locate element in DOM or Shadow DOM using dataset token or ID/Name
        const targetElements = scanDOMRecursively(
          document,
          el => el.dataset.loopbackId === uniqueId || el.id === uniqueId || el.name === uniqueId
        );

        if (targetElements.length > 0) {
          const el = targetElements[0];
          if (el.tagName === 'SELECT') {
            // Find option matching text or value
            const options = Array.from(el.options);
            const matchedOpt = options.find(o => 
              o.text.toLowerCase().includes(String(value).toLowerCase()) ||
              o.value.toLowerCase() === String(value).toLowerCase()
            );
            if (matchedOpt) {
              el.value = matchedOpt.value;
              triggerInputEvents(el, matchedOpt.value);
              filledCount++;
            }
          } else {
            triggerInputEvents(el, value);
            filledCount++;
          }
        }
      }

      sendResponse({ success: true, filledCount });
      return true;
    }
  });

  // ==========================================
  // 7. FLOATING SIDEBAR LAUNCHER & DRAWER
  // ==========================================
  if (window.top === window) {
    function injectSidebarWidget() {
      if (document.getElementById('loopback-ai-sidebar-root')) return;

      const host = document.createElement('div');
      host.id = 'loopback-ai-sidebar-root';
      host.style.position = 'fixed';
      host.style.top = '0';
      host.style.right = '0';
      host.style.width = '0';
      host.style.height = '0';
      host.style.zIndex = '2147483647';
      host.style.pointerEvents = 'none';

      const shadow = host.attachShadow({ mode: 'open' });

      shadow.innerHTML = `
        <style>
          :host {
            all: initial;
            font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
          }
          .launcher-pill {
            position: fixed;
            top: 180px;
            right: 0;
            z-index: 2147483646;
            background: linear-gradient(180deg, #0f172a, #1e293b);
            border: 1px solid #38bdf8;
            border-right: none;
            color: #ffffff;
            border-radius: 10px 0 0 10px;
            padding: 14px 8px;
            width: 44px;
            min-height: 96px;
            cursor: pointer;
            pointer-events: auto;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 10px;
            box-shadow: -4px 0 20px rgba(56, 189, 248, 0.3);
            transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
            user-select: none;
          }
          .launcher-pill:hover {
            width: 50px;
            background: linear-gradient(180deg, #1e293b, #334155);
            box-shadow: -6px 0 25px rgba(56, 189, 248, 0.55);
          }
          .launcher-icon {
            font-size: 18px;
            filter: drop-shadow(0 0 6px rgba(245, 158, 11, 0.6));
          }
          .launcher-text {
            writing-mode: vertical-rl;
            text-orientation: mixed;
            font-size: 11px;
            font-weight: 700;
            letter-spacing: 1.5px;
            color: #38bdf8;
            text-transform: uppercase;
          }
          .drawer-container {
            position: fixed;
            top: 0;
            right: 0;
            width: 385px;
            height: 100vh;
            z-index: 2147483647;
            background: #ffffff;
            box-shadow: -8px 0 30px rgba(0, 0, 0, 0.15);
            transform: translateX(100%);
            transition: transform 0.35s cubic-bezier(0.16, 1, 0.3, 1);
            pointer-events: auto;
            display: flex;
            flex-direction: column;
          }
          .drawer-container.open {
            transform: translateX(0);
          }
          .drawer-content {
            flex: 1;
            display: flex;
            flex-direction: column;
            width: 100%;
            height: 100%;
            overflow-y: auto;
          }
        </style>
        <div class="launcher-pill" id="pill" title="Open LoopBack AI Assistant" style="display: none !important;">
          <span class="launcher-icon">⚡</span>
          <span class="launcher-text">LoopBack</span>
        </div>
        <div class="drawer-container" id="drawer">
          <div class="drawer-content" id="drawer-content"></div>
        </div>
      `;

      document.body.appendChild(host);

      const pill = shadow.getElementById('pill');
      const drawer = shadow.getElementById('drawer');
      const drawerContent = shadow.getElementById('drawer-content');
      let isOpen = false;
      let isLoaded = false;

      async function renderDirectSidebar() {
        if (isLoaded) return;
        try {
          const [htmlRes, cssRes] = await Promise.all([
            fetch(chrome.runtime.getURL('popup.html')),
            fetch(chrome.runtime.getURL('popup.css'))
          ]);
          const htmlText = await htmlRes.text();
          const cssText = await cssRes.text();

          const bodyMatch = htmlText.match(/<body>([\s\S]*?)<\/body>/i);
          const bodyContent = bodyMatch ? bodyMatch[1] : htmlText;

          drawerContent.innerHTML = `
            <style>
              ${cssText}
              .app-container {
                width: 100% !important;
                min-height: 100vh !important;
                height: auto !important;
                background-color: #ffffff !important;
                color: #0f172a !important;
                font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif !important;
                box-sizing: border-box !important;
                overflow-x: hidden !important;
              }
              .status-pills { display: none !important; }
              .sidebar-close-btn { display: flex !important; }
            </style>
            ${bodyContent}
          `;

          initSidebarLogic(shadow);
          isLoaded = true;
        } catch (err) {
          console.error('Failed to load LoopBack AI sidebar content:', err);
        }
      }

      function initSidebarLogic(root) {
        // Tabs
        const tabBtns = root.querySelectorAll('.tab-btn');
        const tabPanes = root.querySelectorAll('.tab-pane');
        tabBtns.forEach(btn => {
          btn.addEventListener('click', () => {
            tabBtns.forEach(b => b.classList.remove('active'));
            tabPanes.forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            const target = root.querySelector('#' + btn.dataset.tab);
            if (target) target.classList.add('active');
          });
        });

        // Close button
        const btnClose = root.querySelector('#btn-close-sidebar');
        if (btnClose) btnClose.addEventListener('click', () => toggleSidebar(false));

        // Toast
        function showToast(msg) {
          const toast = root.querySelector('#toast');
          const msgEl = root.querySelector('#toast-message');
          if (toast && msgEl) {
            msgEl.innerText = msg;
            toast.classList.remove('hidden');
            setTimeout(() => toast.classList.add('hidden'), 2500);
          }
        }

        const profFields = {
          fullName: root.querySelector('#prof-fullname'),
          email: root.querySelector('#prof-email'),
          phone: root.querySelector('#prof-phone'),
          linkedin: root.querySelector('#prof-linkedin'),
          github: root.querySelector('#prof-github'),
          yearsOfExperience: root.querySelector('#prof-yoe'),
          salaryExpectation: root.querySelector('#prof-salary'),
          noticePeriod: root.querySelector('#prof-notice'),
          sponsorship: root.querySelector('#prof-sponsorship'),
          summary: root.querySelector('#prof-summary'),
          skills: root.querySelector('#prof-skills')
        };

        let masterProfile = {};
        let knowledgeBank = {};

        async function loadData() {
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
          knowledgeBank = data.knowledgeBank || {};

          for (const [key, el] of Object.entries(profFields)) {
            if (el && masterProfile[key]) el.value = masterProfile[key];
          }
          renderKB();
        }

        function renderKB() {
          const list = root.querySelector('#kb-rules-list');
          if (!list) return;
          list.innerHTML = '';
          const entries = Object.entries(knowledgeBank);
          if (entries.length === 0) {
            list.innerHTML = '<p class="helper-text">No custom rules learned yet.</p>';
            return;
          }
          for (const [q, a] of entries) {
            const item = document.createElement('div');
            item.className = 'rule-item';
            item.innerHTML = `
              <div>
                <div class="rule-q">${q}</div>
                <div class="rule-a">${a}</div>
              </div>
              <button class="btn-del-rule" data-rule="${q}" title="Delete rule">✕</button>
            `;
            list.appendChild(item);
          }
          list.querySelectorAll('.btn-del-rule').forEach(btn => {
            btn.addEventListener('click', async (e) => {
              delete knowledgeBank[e.target.dataset.rule];
              await chrome.storage.local.set({ knowledgeBank });
              renderKB();
              showToast('Rule deleted');
            });
          });
        }

        const btnSaveProf = root.querySelector('#btn-save-profile');
        if (btnSaveProf) {
          btnSaveProf.addEventListener('click', async (e) => {
            e.preventDefault();
            for (const [key, el] of Object.entries(profFields)) {
              if (el) masterProfile[key] = el.value.trim();
            }
            await chrome.storage.local.set({ profile: masterProfile });
            showToast('✅ Master Profile Saved!');
          });
        }

        const btnAddKb = root.querySelector('#btn-add-kb');
        if (btnAddKb) {
          btnAddKb.addEventListener('click', async (e) => {
            e.preventDefault();
            const q = root.querySelector('#kb-question')?.value.trim();
            const a = root.querySelector('#kb-answer')?.value.trim();
            if (!q || !a) {
              showToast('Please enter both question and answer.');
              return;
            }
            knowledgeBank[q] = a;
            await chrome.storage.local.set({ knowledgeBank });
            if (root.querySelector('#kb-question')) root.querySelector('#kb-question').value = '';
            if (root.querySelector('#kb-answer')) root.querySelector('#kb-answer').value = '';
            renderKB();
            showToast('Rule added to Knowledge Bank!');
          });
        }

        // AI Analysis Button
        const btnAnalyze = root.querySelector('#btn-analyze');
        if (btnAnalyze) {
          btnAnalyze.addEventListener('click', async () => {
            btnAnalyze.disabled = true;
            btnAnalyze.innerHTML = `<span class="btn-icon">⚙️</span><span class="btn-text">Scanning & Analyzing...</span>`;

            const scanResult = typeof window.__loopbackScanForm === 'function' ? window.__loopbackScanForm() : { fields: [], metadata: null };
            const fields = scanResult.fields || [];
            const jobMetadata = scanResult.metadata || null;

            if (!fields || fields.length === 0) {
              showToast('No input fields detected on this page.');
              btnAnalyze.disabled = false;
              btnAnalyze.innerHTML = `<span class="btn-icon">✨</span><span class="btn-text">Run AI Field Analysis</span>`;
              return;
            }

            chrome.runtime.sendMessage({
              action: 'ANALYZE_FIELDS',
              fields,
              jobMetadata,
              profile: masterProfile,
              knowledgeBank
            }, res => {
              btnAnalyze.disabled = false;
              btnAnalyze.innerHTML = `<span class="btn-icon">✨</span><span class="btn-text">Run AI Field Analysis</span>`;
              if (!res || !res.answers) {
                showToast('Error interpreting fields.');
                return;
              }

              const reviewDrawer = root.querySelector('#review-drawer');
              const fieldsList = root.querySelector('#fields-list');
              const fieldsCount = root.querySelector('#fields-count');
              if (reviewDrawer && fieldsList) {
                fieldsList.innerHTML = '';
                fieldsCount.innerText = `${fields.length} fields detected`;

                const mappedFields = fields.filter(item => (res.answers[item.identifier] || '[NEED_INPUT]') !== '[NEED_INPUT]');
                const reviewFields = fields.filter(item => (res.answers[item.identifier] || '[NEED_INPUT]') === '[NEED_INPUT]');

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
                    const ans = res.answers[item.identifier];
                    const label = item.label || item.id || 'Field';
                    mappedHTML += `
                      <div class="mapped-row">
                        <span class="mapped-row-label" title="${label}">${label}</span>
                        <span class="mapped-row-val">${ans}</span>
                        <input type="hidden" class="field-input" data-id="${item.identifier}" value="${ans}">
                      </div>
                    `;
                  });

                  mappedCard.innerHTML = mappedHTML;
                  fieldsList.appendChild(mappedCard);
                }

                // 2. Review Cards (Orange)
                reviewFields.forEach((item, idx) => {
                  const label = item.label || item.id || 'Field ' + (idx + 1);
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

                  if (item.type === 'select-one' || item.type === 'select' || (item.options && item.options.length > 0)) {
                    const select = document.createElement('select');
                    select.className = 'field-input';
                    select.dataset.id = item.identifier;
                    const defaultOpt = document.createElement('option');
                    defaultOpt.value = '';
                    defaultOpt.text = 'Select option...';
                    select.appendChild(defaultOpt);

                    for (const opt of item.options) {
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
                    input.dataset.id = item.identifier;
                    input.value = '';
                    input.placeholder = 'Enter value manually...';
                    card.appendChild(input);
                  }

                  fieldsList.appendChild(card);
                });

                reviewDrawer.style.display = 'block';
              }
            });
          });
        }

        // Confirm Fill
        const btnConfirm = root.querySelector('#btn-confirm-fill');
        if (btnConfirm) {
          btnConfirm.addEventListener('click', async () => {
            const inputs = root.querySelectorAll('.field-input');
            const answers = {};
            inputs.forEach(inp => {
              if (inp.dataset.id) answers[inp.dataset.id] = inp.value;
            });
            if (typeof window.__loopbackFillForm === 'function') {
              const count = window.__loopbackFillForm(answers);
              showToast(`⚡ Populated ${count} fields on webpage!`);
            }
          });
        }

        // Server Health Status
        function pingStatus() {
          const statusLlm = root.querySelector('#status-llm');
          const statusBridge = root.querySelector('#status-bridge');
          chrome.runtime.sendMessage({ action: 'CHECK_HEALTH' }, res => {
            if (statusLlm) {
              if (chrome.runtime.lastError || !res || !res.online) statusLlm.classList.remove('online');
              else statusLlm.classList.add('online');
            }
          });
          fetch('http://localhost:1234/health').then(r => {
            if (statusBridge) statusBridge.classList.add('online');
          }).catch(() => {
            if (statusBridge) statusBridge.classList.remove('online');
          });
        }

        // Standalone Job Tracker
        const btnReGlean = root.querySelector('#btn-re-glean');
        const btnTrackNotion = root.querySelector('#btn-track-notion');

        function populateSidebarTrackerForm(meta) {
          if (!meta) return;
          const trackCompany = root.querySelector('#track-company');
          const trackPosition = root.querySelector('#track-position');
          const trackPlatform = root.querySelector('#track-platform');
          const trackYoe = root.querySelector('#track-yoe');
          const trackUrl = root.querySelector('#track-url');
          const trackJd = root.querySelector('#track-jd');
          const trackDate = root.querySelector('#track-date');

          if (trackCompany && meta.companyName) trackCompany.value = meta.companyName;
          if (trackPosition && meta.position) trackPosition.value = meta.position;
          if (trackPlatform && meta.platform) {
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

        function gleanSidebarJobDetails() {
          const meta = scrapeJobMetadata();
          if (meta) populateSidebarTrackerForm(meta);
        }

        if (btnReGlean) {
          btnReGlean.addEventListener('click', () => {
            gleanSidebarJobDetails();
            showToast('🔄 Re-gleaned job details from webpage!');
          });
        }

        if (btnTrackNotion) {
          btnTrackNotion.addEventListener('click', async () => {
            const companyName = root.querySelector('#track-company')?.value?.trim() || 'Unknown Company';
            const position = root.querySelector('#track-position')?.value?.trim() || 'Untitled Position';
            const platform = root.querySelector('#track-platform')?.value || 'Linkedin';
            const outcome = root.querySelector('#track-outcome')?.value || 'Pending';
            const applicationDate = root.querySelector('#track-date')?.value || new Date().toISOString().split('T')[0];
            const jobUrl = root.querySelector('#track-url')?.value?.trim() || window.location.href;
            const yoeRequirements = root.querySelector('#track-yoe')?.value?.trim() || '';
            const jobDescription = root.querySelector('#track-jd')?.value?.trim() || '';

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
                  showToast('📌 Recorded locally! (Configure NOTION_TOKEN in Settings to sync)');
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

        loadData();
        pingStatus();
        gleanSidebarJobDetails();
      }

      function toggleSidebar(forceState) {
        isOpen = forceState !== undefined ? forceState : !isOpen;
        if (isOpen) {
          renderDirectSidebar();
          drawer.classList.add('open');
          pill.style.transform = 'translateX(100%)';
        } else {
          drawer.classList.remove('open');
          pill.style.transform = 'translateX(0)';
        }
      }

      pill.addEventListener('click', () => toggleSidebar(true));

      chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === 'TOGGLE_SIDEBAR') {
          toggleSidebar();
          sendResponse({ open: isOpen });
        }
      });
    }

    if (document.body) {
      injectSidebarWidget();
    } else {
      window.addEventListener('DOMContentLoaded', injectSidebarWidget);
    }
  }
})();
