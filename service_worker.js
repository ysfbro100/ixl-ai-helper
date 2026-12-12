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

async function sendScreenshotToGemini(screenshot) {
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

  const response = await fetch(screenshot);
  const file = new File([await response.blob()], "ixl-question.png", {
    type: "image/png"
  });
  const fileInput = [...document.querySelectorAll('input[type="file"]')]
    .find(input => !input.accept || /image|png|jpe?g/i.test(input.accept));
  if (!fileInput) {
    throw new Error("Gemini's image upload control was not found.");
  }

  const transfer = new DataTransfer();
  transfer.items.add(file);
  fileInput.files = transfer.files;
  fileInput.dispatchEvent(new Event("input", { bubbles: true }));
  fileInput.dispatchEvent(new Event("change", { bubbles: true }));

  const composer = document.querySelector(
    'rich-textarea [contenteditable="true"], ' +
    '[contenteditable="true"][role="textbox"], ' +
    '[contenteditable="true"], textarea'
  );
  if (!composer) {
    throw new Error("Gemini's prompt box was not found.");
  }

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
    const modelResponses = [...document.querySelectorAll("model-response")];
    const roleResponses = [...document.querySelectorAll('[data-message-author-role="assistant"]')];
    return (modelResponses.length ? modelResponses : roleResponses)
      .map(node => ({ node, text: (node.innerText || "").trim() }))
      .filter(item => item.text);
  };
  const before = getResponses();
  const previousText = before.length ? before[before.length - 1].text : "";

  let sendButton;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    sendButton = [...document.querySelectorAll("button")].find(button => {
      const label = [
        button.getAttribute("aria-label"),
        button.getAttribute("title"),
        button.getAttribute("data-testid"),
        button.innerText
      ].filter(Boolean).join(" ").toLowerCase();
      return button.getClientRects().length > 0 &&
        !button.disabled &&
        (button.type === "submit" || /\b(send|submit)\b/.test(label));
    });
    if (sendButton) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  if (!sendButton) {
    throw new Error("Gemini's Send button stayed unavailable. The prompt is ready to send manually.");
  }

  sendButton.click();
  showPageToast("Sent to Gemini. I'll copy the answer when it finishes.", "#1976d2");

  (async () => {
    let lastText = "";
    let stableSeconds = 0;
    for (let second = 0; second < 180; second += 1) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      const answers = getResponses();
      const latest = answers.length ? answers[answers.length - 1] : null;
      const isNew = latest &&
        (answers.length > before.length || latest.text !== previousText);
      if (!isNew) continue;

      if (latest.text === lastText) {
        stableSeconds += 1;
      } else {
        lastText = latest.text;
        stableSeconds = 0;
      }

      const generating = [...document.querySelectorAll("button")].some(button => {
        const label = `${button.getAttribute("aria-label") || ""} ${button.innerText || ""}`.toLowerCase();
        return /\bstop\b|\bcancel\b/.test(label);
      });

      if (stableSeconds >= 5 && !generating) {
        try {
          await navigator.clipboard.writeText(latest.text);
          showPageToast("Gemini answer copied to clipboard.", "#16803c");
          return;
        } catch (error) {
          console.error("Could not copy the Gemini answer:", error);
          showPageToast("Gemini finished, but automatic copy failed. Please copy the answer manually.", "#b45309");
          return;
        }
      }
    }
    showPageToast("Still waiting for Gemini's answer. Copy it manually when ready.", "#b45309");
  })();
}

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
      args: [screenshot]
    });
    if (result?.result?.error) {
      notify(result.result.error);
    }
  } catch (error) {
    console.error("Could not send the IXL screenshot to Gemini:", error);
    notify(error?.message || "Could not send to Gemini. Check that the Gemini tab is open.");
  }
});
