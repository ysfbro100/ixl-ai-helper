(() => {
const existingAura = document.getElementById("ixl-ai-helper-blue-aura");
existingAura?.remove();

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

requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    aura.style.opacity = "0";
  });
});
setTimeout(() => aura.remove(), 1000);
})();
