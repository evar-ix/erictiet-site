/* The island stays tucked into the top bar, and grows out of it while the bar, its
 * "About me" tab or the island is hovered. On touch screens, tap to open or close.
 * The tab is only a hint, so it goes away once the island has been opened twice.
 */
(() => {
  const body = document.body;
  const zones = document.querySelectorAll(".topbar, .mark, .links, .peek, .island");
  const tab = document.querySelector(".peek");
  if (!tab || !document.querySelector(".island")) return;
  let closing = 0;
  let opened = 0;

  const show = (open) => {
    clearTimeout(closing);
    const changed = open !== body.classList.contains("island-open");
    if (open && changed) opened += 1;
    // retired on closing, so it never vanishes from under the pointer
    if (!open && opened >= 2) body.classList.add("learned");
    body.classList.toggle("island-open", open);
    if (changed) dispatchEvent(new CustomEvent("island", { detail: { open } })); // field.js ripples
    tab.setAttribute("aria-expanded", String(open));
  };
  // a short grace period, so moving from the bar down to the island keeps it open
  const closeSoon = () => {
    clearTimeout(closing);
    closing = setTimeout(() => show(false), 350);
  };

  zones.forEach((zone) => {
    zone.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") show(true); });
    zone.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") closeSoon(); });
  });

  addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    if (e.target.closest(".topbar, .peek")) show(!body.classList.contains("island-open"));
    else if (!e.target.closest(".island, .links")) show(false);
  });

  // keyboard users see the details while moving through the bar
  document.addEventListener("focusin", (e) => {
    if (e.target.matches(".links a:focus-visible, .mark:focus-visible, .peek:focus-visible")) show(true);
    else if (e.target !== tab) closeSoon();
  });

  body.classList.add("tuck");
})();
