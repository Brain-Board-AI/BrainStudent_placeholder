(function () {
  const toggleButton = document.getElementById("howToBtn");
  const guidePanel = document.getElementById("howToGuides");
  if (!toggleButton || !guidePanel) return;

  function setOpen(open) {
    toggleButton.setAttribute("aria-expanded", String(open));
    guidePanel.hidden = !open;
  }

  toggleButton.addEventListener("click", function () {
    setOpen(toggleButton.getAttribute("aria-expanded") !== "true");
  });

  new MutationObserver(function () {
    if (document.body.classList.contains("study-mode")) setOpen(false);
  }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
})();
