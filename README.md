# IXL Screenshot to AI (Chrome extension)

Press **Alt+T** while an IXL question is visible and a Gemini tab is open. A blue glow briefly appears, then the extension captures the visible IXL tab, switches to Gemini, waits for the screenshot preview to appear, enters “Give me the straightforward answer to this IXL question.”, and tries Enter with Send-button/form fallbacks. When Gemini finishes, it copies only recognized response content; if it can't isolate the answer, it copies nothing. After copying, it returns to IXL and focuses the detected answer field.

This version targets Gemini only. Gemini's page layout can change; if its upload, send, or response controls are incompatible, the extension reports an error and may leave the prompt ready for manual sending.

## Install

1. Open `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select this folder.
3. Keep an IXL question and a Gemini tab open.
4. If Alt+T is already in use, open `chrome://extensions/shortcuts` and assign another available shortcut.

To update an existing installation, replace `service_worker.js` and `manifest.json` in the folder selected by **Load unpacked**, then press the extension's **Reload** button on `chrome://extensions`. The manifest adds clipboard-write permission so Gemini's completed answer can be copied. Future behavior fixes can be made by replacing only `service_worker.js`.

The screenshot is read from the visible IXL tab and passed to Gemini. This extension does not send the screenshot to a separate service. Use it only with accounts and coursework where AI assistance is allowed.

## Troubleshooting

- **Service worker: inactive** is normally expected: Chrome suspends Manifest V3 workers while idle and wakes them for extension events.
- Check `chrome://extensions/shortcuts` and make sure **Alt+T** is assigned to this extension.
- Keep IXL and Gemini open in Chrome, then press **Alt+T** while the IXL question is visible. The blue glow confirms the shortcut ran.
- If the shortcut does nothing, reload the extension. If Chrome shows an error, open the service worker from `chrome://extensions`, check its Console, and use the first red error to diagnose it.
