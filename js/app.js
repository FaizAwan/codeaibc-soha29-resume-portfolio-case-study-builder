/* ==========================================================================
   app.js — entry point. Loaded by index.html as a module.
   ========================================================================== */

import { initUI } from "./ui.js";

// Initialise once the DOM is ready (module scripts are deferred, but be safe).
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initUI);
} else {
  initUI();
}