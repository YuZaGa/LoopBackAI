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
  // 2. VISUAL FILE DROP HIGHLIGHTER
  // ==========================================
  /**
   * Scans for `<input type="file">` containers and applies an amber highlight.
   */
  function highlightFileDropZones() {
    const fileInputs = scanDOMRecursively(document, el => el.tagName === 'INPUT' && el.type === 'file');
    
    for (const input of fileInputs) {
      // Find suitable visual parent container
      const container = input.closest('label, div.dropzone, div[class*="drop"], div[class*="upload"], form') || input.parentElement;
      if (container && !container.classList.contains('loopback-file-drop-container')) {
        container.classList.add('loopback-file-drop-container');

        // Ensure container position supports absolute badge positioning
        const style = window.getComputedStyle(container);
        if (style.position === 'static') {
          container.style.position = 'relative';
        }

        // Add visual badge if not already present
        if (!container.querySelector('.loopback-file-badge')) {
          const badge = document.createElement('div');
          badge.className = 'loopback-file-badge';
          badge.innerHTML = '⚡ Resume Drop Zone';
          container.appendChild(badge);
        }
      }
    }
  }

  // Run immediately and observe DOM mutations for SPAs
  highlightFileDropZones();
  const mutationObserver = new MutationObserver(() => {
    highlightFileDropZones();
  });
  if (document.body) {
    mutationObserver.observe(document.body, { childList: true, subtree: true });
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

  // ==========================================
  // 5. JOB DESCRIPTION & METADATA SCRAPER
  // ==========================================
  /**
   * Extracts Company Name, Job Title/Position, Platform, and first 2,000 chars of JD text.
   */
  function scrapeJobMetadata() {
    const url = window.location.href;
    const lowerUrl = url.toLowerCase();
    if (lowerUrl.includes('recaptcha') || lowerUrl.includes('turnstile') || lowerUrl.includes('hcaptcha') || lowerUrl.includes('doubleclick') || lowerUrl.includes('googleads')) {
      return null;
    }
    
    // Detect platform
    let platform = 'Website';
    if (url.includes('linkedin.com')) platform = 'LinkedIn';
    else if (url.includes('greenhouse.io')) platform = 'Greenhouse';
    else if (url.includes('lever.co')) platform = 'Lever';
    else if (url.includes('workday.com')) platform = 'Workday';
    else if (url.includes('ashbyhq.com')) platform = 'Ashby';
    else if (url.includes('smartrecruiters.com')) platform = 'SmartRecruiters';

    // Extract Job Position / Title
    let position = '';
    const h1 = document.querySelector('h1');
    if (h1) {
      position = h1.innerText.trim();
    }
    if (!position) {
      position = document.title.split(/[-|–]/)[0].trim();
    }

    // Extract Company Name
    let companyName = '';
    // Look for common class names or meta tags
    const companySelectors = [
      'a[class*="company"]', 'span[class*="company"]', 'div[class*="company"]',
      '.topcard__org-name-link', '.job-details-jobs-unified-top-card__company-name',
      'meta[property="og:site_name"]'
    ];
    for (const sel of companySelectors) {
      const el = document.querySelector(sel);
      if (el) {
        companyName = el.getAttribute('content') || el.innerText || '';
        companyName = companyName.trim();
        if (companyName) break;
      }
    }
    if (!companyName && document.title.includes(' at ')) {
      const parts = document.title.split(' at ');
      companyName = parts[1] ? parts[1].split(/[-|–]/)[0].trim() : '';
    }
    if (!companyName) {
      // Fallback to domain name
      companyName = window.location.hostname.replace('www.', '').split('.')[0].toUpperCase();
    }

    // Extract primary Job Description text (up to 2,000 characters)
    let jdText = '';
    const jdSelectors = [
      'div[class*="description"]', 'section[class*="description"]',
      'div[class*="job-detail"]', '#job-description', '.jobs-description-content'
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

    // Clean and cap at 2,000 characters as per PRD Section 4.1
    const cleanedJd = jdText.replace(/\s+/g, ' ').trim().slice(0, 2000);

    return {
      companyName,
      position,
      platform,
      jobUrl: url,
      jobDescription: cleanedJd
    };
  }

  // ==========================================
  // 6. CHROME MESSAGE LISTENER
  // ==========================================
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'SCAN_FORM') {
      const fields = scanFormFields();
      const metadata = scrapeJobMetadata();
      highlightFileDropZones();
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
})();
