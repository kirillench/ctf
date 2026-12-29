(() => {
  const overlay = document.createElement("div");
  overlay.id = "brand-transition";
  overlay.setAttribute("aria-hidden", "true");
  document.body.append(overlay);
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  async function fade(from, to) {
    overlay.classList.add("exposing");
    const animation = overlay.animate([{opacity:from}, {opacity:to}], {
      duration:450, easing:"ease-in-out", fill:"forwards"
    });
    await animation.finished;
    overlay.style.opacity = String(to);
    animation.cancel();
  }
  let entering = false;
  try {
    entering = sessionStorage.getItem("cq-brand-transition") === "1";
    sessionStorage.removeItem("cq-brand-transition");
  } catch {}
  if (entering && !reduced()) {
    const reveal = () => fade(1, 0).then(() => overlay.classList.remove("exposing"));
    const waitingForSession = () =>
      /^\/(login|register)\/?$/.test(location.pathname) && !document.querySelector(".auth-layout");
    if (waitingForSession()) {
      overlay.classList.add("exposing");
      overlay.style.opacity = "1";
      const observer = new MutationObserver(() => {
        if (!waitingForSession()) finish();
      });
      // Let the loading state show if the server is slow.
      const timeout = setTimeout(finish, 2000);
      function finish() {
        clearTimeout(timeout);
        observer.disconnect();
        reveal();
      }
      observer.observe(document.getElementById("root"), { childList: true, subtree: true });
    } else {
      reveal();
    }
  }
  let navigating = false;
  document.addEventListener("click", async event => {
    const link = event.target.closest?.("a[href]");
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.altKey || link.target || link.hasAttribute("download")) return;
    const destination = new URL(link.href, location.href);
    if (destination.origin !== location.origin) return;
    const onSite = location.pathname === "/";
    const crossing = onSite
      ? destination.pathname !== "/"
      : destination.pathname === "/";
    if (!crossing || reduced()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (navigating) return;
    navigating = true;
    try {
      await fade(0,1);
      await new Promise(resolve => setTimeout(resolve,100));
      try { sessionStorage.setItem("cq-brand-transition","1"); } catch {}
    } finally { location.assign(destination.href); }
  }, true);
  addEventListener("pageshow", event => {
    if (event.persisted) {
      navigating = false;
      overlay.style.opacity = "0";
      overlay.classList.remove("exposing");
    }
  });
})();
