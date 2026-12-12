function isIxLTab(tab) {
  if (!tab.url) return false;
  try {
    const host = new URL(tab.url).hostname.toLowerCase();
    return host === "ixl.com" || host.endsWith(".ixl.com");
  } catch {
    return false;
  }
}

function isGeminiTab(tab) {
  if (!tab.url) return false;
  try {
    const host = new URL(tab.url).hostname.toLowerCase();
    return host === "gemini.google.com";
  } catch {
    return false;
  }
}

function notify(message) {
  chrome.notifications.create("ixl-ai-helper", {
    type: "basic",
    iconUrl: "icon.png",
    title: "IXL Screenshot to Gemini",
    message
  });
}

function showBlueAura() {
  const previous = document.getElementById("ixl-ai-helper-blue-aura");
  previous?.remove();

  const aura = document.createElement("div");
  aura.id = "ixl-ai-helper-blue-aura";
  aura.setAttribute("aria-hidden", "true");
  aura.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:2147483647",
    "pointer-events:none",
    "opacity:1",
    "transition:opacity 900ms ease-out",
    "background:radial-gradient(ellipse at center, transparent 50%, rgba(40,140,255,.3) 100%)",
    "box-shadow:inset 0 0 48px 14px rgba(40,140,255,.42)"
  ].join(";");
  document.documentElement.appendChild(aura);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    aura.style.opacity = "0";
  }));
  setTimeout(() => aura.remove(), 1000);
}

function focusIxlAnswerBox() {
  const fields = [...document.querySelectorAll(
    'input:not([type="hidden"]):not([type="file"]):not([type="submit"]), ' +
    'textarea, [contenteditable="true"], [role="textbox"]'
  )].filter(element =>
    element.getClientRects().length > 0 &&
    !element.disabled &&
    !element.readOnly
  );
  const ranked = fields.map(element => {
    const details = [
      element.getAttribute("aria-label"),
      element.getAttribute("placeholder"),
      element.getAttribute("name"),
      element.id,
      typeof element.className === "string" ? element.className : ""
    ].filter(Boolean).join(" ").toLowerCase();
    let score = /answer|response|type.*here|enter.*here/.test(details) ? 10 : 0;
    if (element.closest("main")) score += 2;
    if (element.matches('[contenteditable="true"], [role="textbox"]')) score += 2;
    if (/\b(search|filter|navigation)\b/.test(details)) score -= 10;
    return { element, score };
  }).sort((a, b) => b.score - a.score);
  const target = ranked[0];
  if (!target || target.score < 2) {
    return { ok: false, error: "Could not identify the IXL answer box." };
  }

  target.element.scrollIntoView({ block: "center", behavior: "smooth" });
  target.element.focus();
  target.element.click();
  return { ok: true };
}

async function sendScreenshotToGemini(screenshot, sourceTabId) {
  function deepQueryAll(selector, root = document) {
    const found = [];
    const visited = new Set();
    const visit = currentRoot => {
      if (!currentRoot?.querySelectorAll || visited.has(currentRoot)) return;
      visited.add(currentRoot);
      for (const element of currentRoot.querySelectorAll(selector)) found.push(element);
      for (const element of currentRoot.querySelectorAll("*")) {
        if (element.shadowRoot) visit(element.shadowRoot);
      }
    };
    visit(root);
    return [...new Set(found)];
  }

  function showPageToast(text, color) {
    const previous = document.getElementById("ixl-ai-helper-status");
    previous?.remove();
    const toast = document.createElement("div");
    toast.id = "ixl-ai-helper-status";
    toast.textContent = text;
    toast.style.cssText = [
      "position:fixed",
      "top:18px",
      "right:18px",
      "z-index:2147483647",
      "max-width:360px",
      "padding:12px 16px",
      "border-radius:8px",
      "background:" + color,
      "color:white",
      "font:14px/1.4 Arial,sans-serif",
      "box-shadow:0 4px 16px rgba(0,0,0,.25)"
    ].join(";");
    document.documentElement.appendChild(toast);
    setTimeout(() => toast.remove(), 5000);
  }

  async function returnToIxl() {
    try {
      const result = await chrome.runtime.sendMessage({
        type: "ixl-ai-helper-focus-answer",
        tabId: sourceTabId
      });
      if (!result?.ok) {
        showPageToast("Answer copied, but I couldn't focus the IXL answer box.", "#b45309");
      }
    } catch (error) {
      console.error("Could not return to the IXL answer box:", error);
      showPageToast("Answer copied, but I couldn't return to IXL.", "#b45309");
    }
  }

  const response = await fetch(screenshot);
  const file = new File([await response.blob()], "ixl-question.png", {
    type: "image/png"
  });
  const fileInput = deepQueryAll('input-companion-uploader input[type="file"]')[0] ||
    deepQueryAll('input[type="file"][name="Filedata"]')[0] ||
    deepQueryAll('input[type="file"]')
    .find(input => !input.accept || /image|png|jpe?g/i.test(input.accept));
  if (!fileInput) {
    throw new Error("Gemini's image upload control was not found.");
  }

  const composer = deepQueryAll(
    'rich-textarea [contenteditable="true"], ' +
    '[contenteditable="true"][role="textbox"], ' +
    '[contenteditable="true"], textarea'
  )[0];
  if (!composer) {
    throw new Error("Gemini's prompt box was not found.");
  }

  const imagePreviewSources = () => deepQueryAll("img")
    .filter(image => image.getClientRects().length > 0 &&
      image.complete &&
      image.naturalWidth >= 256 &&
      /^blob:/i.test(image.currentSrc || image.src))
    .map(image => image.currentSrc || image.src);
  const previousPreviewSources = new Set(imagePreviewSources());

  const transfer = new DataTransfer();
  transfer.items.add(file);
  fileInput.files = transfer.files;
  fileInput.dispatchEvent(new Event("input", { bubbles: true }));
  fileInput.dispatchEvent(new Event("change", { bubbles: true }));

  showPageToast("Waiting for Gemini to finish loading the screenshot...", "#1976d2");
  let attachedPolls = 0;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const newPreview = imagePreviewSources().some(source =>
      !previousPreviewSources.has(source)
    );
    const uploading = deepQueryAll('[aria-busy="true"], [role="progressbar"]')
      .some(element => element.getClientRects().length > 0);

    if (newPreview && !uploading) {
      attachedPolls += 1;
      if (attachedPolls >= 3) break;
    } else {
      attachedPolls = 0;
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (attachedPolls < 3) {
    throw new Error("Gemini did not finish loading the screenshot preview. I did not send the prompt.");
  }
  await new Promise(resolve => setTimeout(resolve, 1300));

  const prompt = "Give me the straightforward answer to this IXL question.";
  composer.focus();
  if (composer instanceof HTMLTextAreaElement) {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value"
    )?.set;
    setter?.call(composer, prompt);
    composer.dispatchEvent(new Event("input", { bubbles: true }));
  } else {
    document.execCommand("selectAll", false);
    const inserted = document.execCommand("insertText", false, prompt);
    if (!inserted || composer.innerText.trim() !== prompt) {
      composer.textContent = prompt;
      composer.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: prompt
      }));
    }
  }

  const getResponses = () => {
    const modelResponses = deepQueryAll("model-response");
    const roleResponses = deepQueryAll('[data-message-author-role="assistant"]');
    return (modelResponses.length ? modelResponses : roleResponses)
      .map(node => ({ node, text: (node.innerText || "").trim() }))
      .filter(item => item.text);
  };
  const getAnswerText = responseNode => {
    const markdown = deepQueryAll(".markdown-main-panel", responseNode);
    const modelText = deepQueryAll(".model-response-text", responseNode);
    const markdownBlocks = deepQueryAll(".markdown", responseNode);
    const messageContent = deepQueryAll("message-content", responseNode);
    const source = markdown[0] || modelText[0] || markdownBlocks[0] || messageContent[0];
    if (!source) return "";
    const clone = source.cloneNode(true);
    clone.querySelectorAll(
      'button, [role="button"], svg, img, input, textarea, ' +
      '[aria-label*="copy" i], [class*="attachment" i]'
    ).forEach(element => element.remove());
    return (clone.innerText || clone.textContent || "")
      .replace(/^\s*Gemini\s+(?:said|says)\s*:?\s*/i, "")
      .replace(/\bixl-question\.png\b/gi, "")
      .replace(/Give me the straightforward answer to this IXL question\.?/gi, "")
      .trim();
  };
  const before = getResponses();
  const previousText = before.length ? before[before.length - 1].text : "";

  const composerText = () => composer instanceof HTMLTextAreaElement
    ? composer.value.trim()
    : (composer.innerText || "").trim();
  const responseStarted = () => {
    const answers = getResponses();
    const generating = deepQueryAll("button").some(button => {
      const label = `${button.getAttribute("aria-label") || ""} ${button.innerText || ""}`.toLowerCase();
      return /\bstop\b|\bcancel\b/.test(label);
    });
    return generating || answers.length > before.length ||
      (answers.length > 0 && answers[answers.length - 1].text !== previousText);
  };
  const enter = (type) => composer.dispatchEvent(new KeyboardEvent(type, {
    key: "Enter",
    code: "Enter",
    keyCode: 13,
    which: 13,
    bubbles: true,
    cancelable: true
  }));
  enter("keydown");
  enter("keypress");
  enter("keyup");
  await new Promise(resolve => setTimeout(resolve, 600));

  if (!responseStarted() && composerText()) {
    let sendButton;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const buttons = deepQueryAll("button");
      sendButton = buttons.find(button => {
        const label = [
          button.getAttribute("aria-label"),
          button.getAttribute("title"),
          button.getAttribute("data-testid"),
          button.innerText
        ].filter(Boolean).join(" ").toLowerCase();
        return button.getClientRects().length > 0 &&
          !button.disabled &&
          /\bsend\b/.test(label);
      });
      if (!sendButton) {
        sendButton = buttons.find(button =>
          button.getClientRects().length > 0 &&
          !button.disabled &&
          button.type === "submit"
        );
      }
      if (sendButton) break;
      await new Promise(resolve => setTimeout(resolve, 200));
    }

    if (!sendButton) {
      throw new Error("Enter did not submit and Gemini's Send button was not found. The prompt is still ready.");
    }
    sendButton.click();
    await new Promise(resolve => setTimeout(resolve, 800));
  }

  if (!responseStarted() && composerText()) {
    const form = composer.closest("form");
    if (form) {
      form.requestSubmit();
      await new Promise(resolve => setTimeout(resolve, 800));
    }
  }

  if (!responseStarted() && composerText()) {
    throw new Error("Gemini did not start the request. The screenshot and prompt are still unsent.");
  }

  showPageToast("Prompt submitted. I'll copy the answer when Gemini finishes.", "#1976d2");

  (async () => {
    let lastText = "";
    let stableSeconds = 0;
    for (let second = 0; second < 180; second += 1) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      const answers = getResponses();
      const latest = answers.length ? answers[answers.length - 1] : null;
      const isNew = latest &&
        (answers.length > before.length || latest.text !== previousText);
      if (!isNew) {
        if (second >= 12 && composerText() && !responseStarted()) {
          showPageToast("Gemini hasn't started replying. Press Enter or Send manually.", "#b45309");
          return;
        }
        continue;
      }

      if (latest.text === lastText) {
        stableSeconds += 1;
      } else {
        lastText = latest.text;
        stableSeconds = 0;
      }

      const generating = deepQueryAll("button").some(button => {
        const label = `${button.getAttribute("aria-label") || ""} ${button.innerText || ""}`.toLowerCase();
        return /\bstop\b|\bcancel\b/.test(label);
      });

      if (stableSeconds >= 5 && !generating) {
        const answer = getAnswerText(latest.node);
        if (!answer || /ixl-question\.png/i.test(answer)) {
          showPageToast("Gemini finished, but I couldn't isolate its answer. Nothing was copied.", "#b45309");
          return;
        }
        try {
          await navigator.clipboard.writeText(answer);
          showPageToast("Gemini answer copied to clipboard.", "#16803c");
          await returnToIxl();
          return;
        } catch (error) {
          console.error("Could not copy the Gemini answer with the Clipboard API:", error);
        }

        const copyField = document.createElement("textarea");
        copyField.value = answer;
        copyField.setAttribute("readonly", "");
        copyField.style.cssText = "position:fixed;left:-9999px;top:0";
        document.body.appendChild(copyField);
        copyField.select();
        const copied = document.execCommand("copy");
        copyField.remove();
        if (copied) {
          showPageToast("Gemini answer copied to clipboard.", "#16803c");
          await returnToIxl();
        } else {
          showPageToast("Gemini finished, but copying failed. Nothing else was copied.", "#b45309");
        }
        return;
      }
    }
    showPageToast("Still waiting for Gemini's answer. Copy it manually when ready.", "#b45309");
  })();
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id ||
      message?.type !== "ixl-ai-helper-focus-answer" ||
      !Number.isInteger(message.tabId)) {
    return;
  }

  (async () => {
    const tab = await chrome.tabs.get(message.tabId);
    if (!isIxLTab(tab)) throw new Error("The source tab is no longer an IXL page.");
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: focusIxlAnswerBox
    });
    sendResponse(result?.result || { ok: false });
  })().catch(error => {
    console.error("Could not focus the IXL answer box:", error);
    sendResponse({ ok: false, error: error.message });
  });
  return true;
});

chrome.commands.onCommand.addListener(async command => {
  if (command !== "capture-and-send") return;

  try {
    const [source] = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true
    });
    if (!isIxLTab(source || {})) {
      notify("Open the IXL question first, then press Alt+T.");
      return;
    }

    const screenshot = await chrome.tabs.captureVisibleTab(source.windowId, {
      format: "png"
    });
    await chrome.scripting.executeScript({
      target: { tabId: source.id },
      func: showBlueAura
    });

    const tabs = await chrome.tabs.query({});
    const target = tabs
      .filter(tab => tab.id !== source.id && isGeminiTab(tab))
      .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
    if (!target?.id) {
      notify("Open Gemini in another tab, then press Alt+T again.");
      return;
    }

    await chrome.tabs.update(target.id, { active: true });
    await chrome.windows.update(target.windowId, { focused: true });
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: target.id },
      func: sendScreenshotToGemini,
      args: [screenshot, source.id]
    });
    if (result?.result?.error) {
      notify(result.result.error);
    }
  } catch (error) {
    console.error("Could not send the IXL screenshot to Gemini:", error);
    notify(error?.message || "Could not send to Gemini. Check that the Gemini tab is open.");
  }
});
