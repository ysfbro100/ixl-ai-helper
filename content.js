(() => {
const PROMPT = "Give me the straightforward answer to this IXL question.";

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function findComposer() {
  return document.querySelector(
    '[contenteditable="true"][role="textbox"], ' +
    '[contenteditable="true"], textarea, ' +
    'textarea[placeholder], [role="textbox"]'
  );
}

function setComposerText(element, text) {
  element.focus();

  if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
    const setter = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(element),
      "value"
    )?.set;
    setter?.call(element, text);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }

  document.execCommand("selectAll", false);
  const inserted = document.execCommand("insertText", false, text);
  if (!inserted || element.innerText.trim() !== text) {
    element.textContent = text;
    element.dispatchEvent(new InputEvent("input", {
      bubbles: true,
      inputType: "insertText",
      data: text
    }));
  }
}

async function waitForSendButton() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const send = [...document.querySelectorAll("button")].find(button => {
      const label = [
        button.getAttribute("aria-label"),
        button.getAttribute("title"),
        button.getAttribute("data-testid"),
        button.innerText
      ].filter(Boolean).join(" ").toLowerCase();
      const visible = button.getClientRects().length > 0;
      return visible && !button.disabled &&
        (button.type === "submit" || /\b(send|submit)\b/.test(label));
    });

    if (send) return send;
    await wait(200);
  }

  throw new Error("The AI chat's Send button stayed unavailable; the prompt is ready to send manually.");
}

if (!globalThis.__ixlAiHelperListenerInstalled) {
  globalThis.__ixlAiHelperListenerInstalled = true;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type !== "send-ixl-screenshot") return;

    (async () => {
      const response = await fetch(message.screenshot);
      const blob = await response.blob();
      const file = new File([blob], "ixl-question.png", { type: "image/png" });
      const fileInput = [...document.querySelectorAll('input[type="file"]')]
        .find(input => !input.accept || /image|png|jpe?g/i.test(input.accept));

      if (!fileInput) {
        throw new Error("This AI page does not expose an image upload field.");
      }

      const transfer = new DataTransfer();
      transfer.items.add(file);
      fileInput.files = transfer.files;
      fileInput.dispatchEvent(new Event("input", { bubbles: true }));
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));

      await wait(1000);
      const composer = findComposer();
      if (!composer) throw new Error("Could not find the AI chat input.");

      setComposerText(composer, PROMPT);
      const send = await waitForSendButton();
      send.click();
      sendResponse({ ok: true });
    })().catch(error => {
      console.error("Could not attach the screenshot or send the prompt:", error);
      sendResponse({ ok: false, error: error.message });
    });

    return true;
  });
}
})();
