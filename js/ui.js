/* ==========================================================================
   ui.js — rendering and event wiring for the CaseForge workspace
   ========================================================================== */

import {
  SECTIONS, getState, getActive, getStatuses, subscribe, onSaveStatus,
  setActive, createCase, updateActive, updateSection, duplicateActive,
  deleteActive, exportJSON, importJSON, getSettings, saveSettings,
} from "./store.js";
import { renderMarkdown, escapeHTML } from "./markdown.js";
import { generateBullets, generateSummary, plain, wordCount } from "./resume.js";

/* ---------- DOM helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const el = {
  caseList: $("#case-list"),
  search: $("#search"),
  workbench: $("#workbench"),
  emptyState: $("#empty-state"),
  stepper: $("#section-stepper"),
  sectionEditor: $("#section-editor"),
  metaForm: $("#meta-form"),
  statusSelect: $("#status-select"),
  pitchCount: $("#pitch-count"),
  chips: $("#chips"),
  chipField: $("#chip-field"),
  bulletList: $("#bullet-list"),
  bulletNew: $("#bullet-new"),
  summaryBox: $("#snap-summary"),
  summaryCount: $("#summary-count"),
  portfolio: $("#portfolio"),
  savedIndicator: $("#saved-indicator"),
  savedText: $("#saved-text"),
  toast: $("#toast"),
  modal: $("#modal-confirm"),
  confirmText: $("#confirm-text"),
  confirmYes: $("#confirm-yes"),
  confirmNo: $("#confirm-no"),
  fileImport: $("#file-import"),
};

/* ---------- UI-only state ---------- */
const ui = {
  view: "split",
  tab: "case",
  step: 0,
  search: "",
  snapshotEl: null,
};

/* ---------- Utilities ---------- */
let toastTimer = null;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove("show"), 2200);
}

function confirmAction(text) {
  return new Promise(resolve => {
    el.confirmText.textContent = text;
    el.modal.classList.remove("hidden");
    el.confirmYes.focus();
    const done = ok => {
      el.modal.classList.add("hidden");
      el.confirmYes.onclick = el.confirmNo.onclick = null;
      resolve(ok);
    };
    el.confirmYes.onclick = () => done(true);
    el.confirmNo.onclick = () => done(false);
  });
}

function download(name, text, type = "application/json") {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${label} copied`);
  } catch {
    // Fallback for restricted contexts
    const ta = Object.assign(document.createElement("textarea"), { value: text });
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    toast(`${label} copied`);
  }
}

/* ---------- Markdown export ---------- */
function toMarkdown(c) {
  const lines = [`# ${c.title}`];
  const meta = [c.role, c.timeline, c.status].filter(Boolean).join(" · ");
  if (meta) lines.push(`*${meta}*`, "");
  if (c.pitch) lines.push(`> ${c.pitch}`, "");
  if (c.tags.length) lines.push(`**Tech:** ${c.tags.join(", ")}`, "");
  const links = [["Live", c.live], ["Repo", c.repo], ["Demo", c.demo]].filter(([, u]) => u);
  if (links.length) lines.push(links.map(([k, u]) => `[${k}](${u})`).join(" · "), "");
  for (const s of SECTIONS) {
    const body = c.sections[s.id]?.trim();
    if (!body) continue;
    lines.push(`## ${s.title}`, "", body, "");
  }
  return lines.join("\n");
}

function toBulletText(c) {
  const bullets = getBullets(c);
  const summary = c.snapshot.summary?.trim();
  const out = [];
  if (summary) out.push(summary, "");
  out.push(...bullets.map(b => `- ${b}`));
  return out.join("\n");
}

function getBullets(c) {
  if (Array.isArray(c.snapshot.bullets)) return c.snapshot.bullets;
  return [];
}

/* ---------- Sidebar ---------- */
function renderSidebar(state) {
  const q = ui.search.trim().toLowerCase();
  const list = state.cases.filter(c =>
    !q || c.title.toLowerCase().includes(q) || (c.tags || []).some(t => t.toLowerCase().includes(q))
  );
  el.caseList.innerHTML = "";
  if (!list.length) {
    el.caseList.innerHTML = `<p class="muted" style="padding:10px 12px">No matches.</p>`;
    return;
  }
  for (const c of list) {
    const btn = document.createElement("button");
    btn.className = "case-item" + (c.id === state.activeId ? " active" : "");
    btn.setAttribute("aria-current", c.id === state.activeId ? "true" : "false");
    const cls = c.status.toLowerCase().includes("ship") ? "shipped"
      : c.status.toLowerCase().includes("progress") ? "progress"
      : c.status.toLowerCase().includes("archiv") ? "archived" : "";
    btn.innerHTML = `
      <span class="ci-title">${escapeHTML(c.title)}</span>
      <span class="ci-meta"><span class="status-pill ${cls}">${escapeHTML(c.status)}</span>${escapeHTML(c.timeline || "")}</span>`;
    btn.addEventListener("click", () => setActive(c.id));
    el.caseList.appendChild(btn);
  }
}

/* ---------- Metadata form ---------- */
function renderStatusOptions() {
  el.statusSelect.innerHTML = getStatuses()
    .map(s => `<option value="${escapeHTML(s)}">${escapeHTML(s)}</option>`).join("");
}

function renderMeta(c) {
  const f = el.metaForm.elements;
  for (const key of ["title", "role", "timeline", "status", "pitch", "live", "repo", "demo"]) {
    if (f[key] && document.activeElement !== f[key]) f[key].value = c[key] || "";
  }
  el.pitchCount.textContent = `${(c.pitch || "").length}/160`;
  renderChips(c);
}

function renderChips(c) {
  el.chips.innerHTML = "";
  c.tags.forEach((tag, i) => {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.innerHTML = `${escapeHTML(tag)}<button type="button" aria-label="Remove ${escapeHTML(tag)}" data-i="${i}">×</button>`;
    el.chips.appendChild(chip);
  });
}

function addTag(raw) {
  const c = getActive();
  if (!c) return;
  const parts = raw.split(",").map(t => t.trim()).filter(Boolean);
  if (!parts.length) return;
  const tags = [...c.tags];
  for (const p of parts) if (!tags.some(t => t.toLowerCase() === p.toLowerCase())) tags.push(p.slice(0, 30));
  updateActive({ tags });
}

/* ---------- Case study sections ---------- */
function renderStepper(c) {
  el.stepper.innerHTML = "";
  SECTIONS.forEach((s, i) => {
    const filled = (c.sections[s.id] || "").trim().length > 0;
    const b = document.createElement("button");
    b.className = "step" + (i === ui.step ? " active" : "") + (filled ? " filled" : "");
    b.innerHTML = `<span class="num">${i + 1}</span>${escapeHTML(s.title)}`;
    b.addEventListener("click", () => { ui.step = i; renderEditor(); });
    el.stepper.appendChild(b);
  });
}

function renderSectionEditor(c) {
  const s = SECTIONS[ui.step];
  const text = c.sections[s.id] || "";
  el.sectionEditor.innerHTML = `
    <div class="section-card">
      <div class="section-head">
        <div>
          <h3>${escapeHTML(s.title)}</h3>
          <p class="section-hint">${escapeHTML(s.hint)}</p>
        </div>
      </div>
      <div class="toolbar-fmt" role="toolbar" aria-label="Formatting">
        <button class="fmt-btn" type="button" data-wrap="**" title="Bold">B</button>
        <button class="fmt-btn" type="button" data-wrap="\`" title="Inline code">{ }</button>
        <button class="fmt-btn" type="button" data-line="- " title="Bullet list">• List</button>
        <button class="fmt-btn" type="button" data-line="1. " title="Numbered steps">1. Steps</button>
        <button class="fmt-btn" type="button" data-line="### " title="Heading">H</button>
      </div>
      <textarea class="input section-textarea" id="section-text" spellcheck="true"
        aria-label="${escapeHTML(s.title)}" placeholder="Write here… (supports **bold**, - lists, 1. steps, \`code\`)">${escapeHTML(text)}</textarea>
      <div class="section-foot">
        <span id="section-count">${wordCount(text)} words · ${text.length} chars</span>
        <div class="step-nav">
          <button class="btn btn-ghost" type="button" id="prev-step" ${ui.step === 0 ? "disabled" : ""}>← Prev</button>
          <button class="btn btn-ghost" type="button" id="next-step" ${ui.step === SECTIONS.length - 1 ? "disabled" : ""}>Next →</button>
        </div>
      </div>
    </div>`;

  const ta = $("#section-text");
  ta.addEventListener("input", () => {
    updateSection(s.id, ta.value);
    $("#section-count").textContent = `${wordCount(ta.value)} words · ${ta.value.length} chars`;
  });
  $("#prev-step").onclick = () => { ui.step = Math.max(0, ui.step - 1); renderEditor(); };
  $("#next-step").onclick = () => { ui.step = Math.min(SECTIONS.length - 1, ui.step + 1); renderEditor(); };
  $$(".fmt-btn", el.sectionEditor).forEach(btn => btn.addEventListener("click", () => applyFormat(ta, btn)));
}

function applyFormat(ta, btn) {
  const start = ta.selectionStart, end = ta.selectionEnd, val = ta.value;
  let next, caret;
  if (btn.dataset.wrap) {
    const w = btn.dataset.wrap;
    const sel = val.slice(start, end) || "text";
    next = val.slice(0, start) + w + sel + w + val.slice(end);
    caret = [start + w.length, start + w.length + sel.length];
  } else {
    const lineStart = val.lastIndexOf("\n", start - 1) + 1;
    const prefix = btn.dataset.line;
    next = val.slice(0, lineStart) + prefix + val.slice(lineStart);
    caret = [start + prefix.length, end + prefix.length];
  }
  ta.value = next;
  ta.focus();
  ta.setSelectionRange(caret[0], caret[1]);
  ta.dispatchEvent(new Event("input"));
}

function renderEditor() {
  const c = getActive();
  if (!c) return;
  renderStepper(c);
  renderSectionEditor(c);
}

/* ---------- Bullets manager ---------- */
function renderBullets(c) {
  const bullets = getBullets(c);
  el.bulletList.innerHTML = "";
  if (!bullets.length) {
    el.bulletList.innerHTML = `<div class="bullet-empty">No bullets yet. Add one above or generate drafts from your case study.</div>`;
  }
  bullets.forEach((text, i) => {
    const li = document.createElement("li");
    li.className = "bullet-item";
    const over = text.length > 160;
    li.innerHTML = `
      <span class="bullet-num">${String(i + 1).padStart(2, "0")}</span>
      <textarea rows="2" aria-label="Bullet ${i + 1}">${escapeHTML(text)}</textarea>
      <div class="bullet-ctrl">
        <button class="icon-btn" data-act="up" title="Move up" ${i === 0 ? "disabled" : ""}>↑</button>
        <button class="icon-btn" data-act="down" title="Move down" ${i === bullets.length - 1 ? "disabled" : ""}>↓</button>
        <button class="icon-btn btn-danger-text" data-act="del" title="Remove">✕</button>
      </div>
      <div class="bullet-foot ${over ? "warn" : ""}">${text.length} chars${over ? " · consider shortening" : ""}</div>`;
    const ta = li.querySelector("textarea");
    ta.addEventListener("input", () => {
      const list = [...getBullets(getActive())];
      list[i] = ta.value;
      saveBullets(list, { rerender: false });
      li.querySelector(".bullet-foot").textContent = `${ta.value.length} chars`;
    });
    li.querySelectorAll("[data-act]").forEach(b => b.addEventListener("click", () => moveBullet(i, b.dataset.act)));
    el.bulletList.appendChild(li);
  });

  const summary = c.snapshot.summary || "";
  if (document.activeElement !== el.summaryBox) el.summaryBox.value = summary;
  el.summaryCount.textContent = `${wordCount(summary)} words`;
}

function saveBullets(list, { rerender = true } = {}) {
  const c = getActive();
  if (!c) return;
  updateActive({ snapshot: { ...c.snapshot, bullets: list } });
  if (rerender) renderBullets(getActive());
}

function moveBullet(i, act) {
  const list = [...getBullets(getActive())];
  if (act === "del") list.splice(i, 1);
  else {
    const j = act === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
  }
  saveBullets(list);
}

/* ---------- Preview ---------- */
function renderPortfolio(c) {
  const meta = [
    c.role && `<span><b>Role</b> ${escapeHTML(c.role)}</span>`,
    c.timeline && `<span><b>Timeline</b> ${escapeHTML(c.timeline)}</span>`,
    c.status && `<span><b>Status</b> ${escapeHTML(c.status)}</span>`,
  ].filter(Boolean).join("");
  const links = [["Live", c.live], ["Repository", c.repo], ["Demo", c.demo]]
    .filter(([, u]) => u)
    .map(([k, u]) => `<a href="${escapeHTML(u)}" target="_blank" rel="noopener noreferrer">${k} ↗</a>`)
    .join("");
  const tags = c.tags.map(t => `<span class="tag">${escapeHTML(t)}</span>`).join("");

  const sections = SECTIONS.map(s => {
    const body = c.sections[s.id]?.trim();
    return `<section class="p-section"><h2>${escapeHTML(s.title)}</h2>${
      body ? renderMarkdown(body) : `<p class="p-empty">Not written yet.</p>`
    }</section>`;
  }).join("");

  el.portfolio.innerHTML = `
    <h1>${escapeHTML(c.title)}</h1>
    ${c.pitch ? `<p class="p-pitch">${escapeHTML(c.pitch)}</p>` : ""}
    ${meta ? `<div class="p-meta">${meta}</div>` : ""}
    ${links ? `<div class="p-links">${links}</div>` : ""}
    ${tags ? `<div class="p-tags">${tags}</div>` : ""}
    <div style="margin-top:28px">${sections}</div>
    ${renderSnapshotBlock(c)}`;
}

function renderSnapshotBlock(c) {
  const bullets = getBullets(c);
  if (!bullets.length && !c.snapshot.summary) return "";
  return `<div class="p-snapshot"><h2>Resume Snapshot</h2>
    ${c.snapshot.summary ? `<p>${escapeHTML(c.snapshot.summary)}</p>` : ""}
    ${bullets.length ? `<ul>${bullets.map(b => `<li>${escapeHTML(b)}</li>`).join("")}</ul>` : ""}
  </div>`;
}

function renderSnapshotView(c) {
  if (!ui.snapshotEl) {
    ui.snapshotEl = document.createElement("section");
    ui.snapshotEl.id = "snapshot-view";
    el.workbench.parentElement.appendChild(ui.snapshotEl);
  }
  const bullets = getBullets(c);
  const summary = c.snapshot.summary || generateSummary(c);
  ui.snapshotEl.innerHTML = `
    <div class="snapshot-card">
      <h2>${escapeHTML(c.title)}</h2>
      <div class="snap-role">${escapeHTML([c.role, c.timeline].filter(Boolean).join(" · "))}</div>
      ${summary ? `<p class="snap-summary">${escapeHTML(summary)}</p>` : ""}
      ${bullets.length
        ? `<ul>${bullets.map(b => `<li>${escapeHTML(b)}</li>`).join("")}</ul>`
        : `<p class="muted">No resume bullets yet. Generate them from the Resume Bullets tab.</p>`}
    </div>`;
}

/* ---------- Topbar / view ---------- */
function setView(view) {
  ui.view = view;
  el.workbench.classList.remove("mode-split", "mode-case", "mode-snapshot");
  el.workbench.classList.add(`mode-${view}`);
  if (view === "snapshot" && getActive()) renderSnapshotView(getActive());
  if (ui.snapshotEl) ui.snapshotEl.style.display = view === "snapshot" ? "block" : "none";
  $$(".seg").forEach(b => {
    const on = b.dataset.view === view;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on);
  });
}

function setTab(tab) {
  ui.tab = tab;
  $$(".tab").forEach(b => {
    const on = b.dataset.tab === tab;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on);
  });
  $$(".tab-panel").forEach(p => p.classList.toggle("hidden", p.dataset.panel !== tab));
}

function setSaveIndicator(status, msg) {
  el.savedIndicator.classList.remove("pending", "error");
  if (status === "pending") { el.savedIndicator.classList.add("pending"); el.savedText.textContent = "Saving…"; }
  else if (status === "error") { el.savedIndicator.classList.add("error"); el.savedText.textContent = msg || "Error"; }
  else el.savedText.textContent = "Saved";
}

/* ---------- Full render ---------- */
function render(state) {
  const c = getActive();
  const hasCase = !!c;
  el.emptyState.classList.toggle("hidden", hasCase);
  el.workbench.classList.toggle("hidden", !hasCase);
  renderSidebar(state);
  if (!hasCase) {
    if (ui.snapshotEl) ui.snapshotEl.style.display = "none";
    return;
  }
  renderMeta(c);
  renderEditor();
  renderBullets(c);
  renderPortfolio(c);
  if (ui.view === "snapshot") renderSnapshotView(c);
}

/* ---------- Actions ---------- */
function newCase() {
  createCase({ title: "Untitled case study" });
  setTab("meta");
  setTimeout(() => $("#meta-form [name=title]")?.focus(), 0);
  toast("New case study created");
}

async function removeCase() {
  const c = getActive();
  if (!c) return;
  const ok = await confirmAction(`Delete "${c.title}"? This cannot be undone.`);
  if (ok) { deleteActive(); toast("Deleted"); }
}

function generateBulletsAction() {
  const c = getActive();
  if (!c) return;
  const existing = getBullets(c);
  const drafts = generateBullets(c, 5);
  if (!drafts.length) return toast("Add some case study content first");
  const merged = [...existing, ...drafts.filter(d => !existing.includes(d))];
  updateActive({
    snapshot: { ...c.snapshot, bullets: merged, summary: c.snapshot.summary || generateSummary(c) },
  });
  toast(`${drafts.length} bullets drafted`);
}

/* ---------- Event wiring ---------- */
function bindEvents() {
  // Sidebar
  $("#btn-new").onclick = newCase;
  $("#btn-new-empty").onclick = newCase;
  el.search.addEventListener("input", () => { ui.search = el.search.value; renderSidebar(getState()); });
  $("#btn-export").onclick = () => {
    download(`caseforge-backup-${new Date().toISOString().slice(0, 10)}.json`, exportJSON());
    toast("Backup exported");
  };
  $("#btn-import").onclick = () => el.fileImport.click();
  el.fileImport.addEventListener("change", async () => {
    const file = el.fileImport.files[0];
    if (!file) return;
    try {
      const n = importJSON(await file.text());
      toast(`Imported ${n} case studies`);
    } catch (e) {
      toast("Import failed: " + e.message);
    }
    el.fileImport.value = "";
  });
  $("#btn-reset").onclick = async () => {
    const ok = await confirmAction("Restore the sample case studies? Your current work will be replaced.");
    if (!ok) return;
    localStorage.removeItem("caseforge.v1");
    location.reload();
  };

  // Topbar
  $$(".seg").forEach(b => b.addEventListener("click", () => setView(b.dataset.view)));
  $("#btn-duplicate").onclick = () => { duplicateActive(); toast("Duplicated"); };
  $("#btn-delete").onclick = removeCase;
  $("#btn-copy-md").onclick = () => { const c = getActive(); if (c) copyText(toMarkdown(c), "Markdown"); };
  $("#btn-copy-bullets").onclick = () => { const c = getActive(); if (c) copyText(toBulletText(c), "Resume bullets"); };
  $("#btn-print").onclick = () => {
    if (ui.view === "split") setView("case");
    setTimeout(() => window.print(), 50);
  };

  // Tabs
  $$(".tab").forEach(b => b.addEventListener("click", () => setTab(b.dataset.tab)));

  // Metadata
  el.metaForm.addEventListener("input", e => {
    const { name, value } = e.target;
    if (!name) return;
    updateActive({ [name]: value });
    if (name === "pitch") el.pitchCount.textContent = `${value.length}/160`;
  });
  el.metaForm.addEventListener("change", e => {
    if (e.target.name === "status") updateActive({ status: e.target.value });
  });
  el.chipField.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addTag(el.chipField.value);
      el.chipField.value = "";
    } else if (e.key === "Backspace" && !el.chipField.value) {
      const c = getActive();
      if (c?.tags.length) updateActive({ tags: c.tags.slice(0, -1) });
    }
  });
  el.chips.addEventListener("click", e => {
    const btn = e.target.closest("button[data-i]");
    if (!btn) return;
    const c = getActive();
    updateActive({ tags: c.tags.filter((_, i) => i !== Number(btn.dataset.i)) });
  });

  // Bullets
  const addBullet = () => {
    const v = el.bulletNew.value.trim();
    if (!v) return;
    saveBullets([...getBullets(getActive()), v]);
    el.bulletNew.value = "";
  };
  $("#btn-add-bullet").onclick = addBullet;
  el.bulletNew.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); addBullet(); } });
  $("#btn-gen-bullets").onclick = generateBulletsAction;
  el.summaryBox.addEventListener("input", () => {
    const c = getActive();
    updateActive({ snapshot: { ...c.snapshot, summary: el.summaryBox.value } });
    el.summaryCount.textContent = `${wordCount(el.summaryBox.value)} words`;
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", e => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "n") { e.preventDefault(); newCase(); }
    else if (mod && e.key === "\\") { e.preventDefault(); setView(ui.view === "split" ? "case" : "split"); }
    else if (mod && e.key.toLowerCase() === "p") { e.preventDefault(); $("#btn-print").click(); }
    else if (e.key === "Escape" && !el.modal.classList.contains("hidden")) el.confirmNo.click();
    else if (e.altKey && /^[1-5]$/.test(e.key)) { ui.step = Number(e.key) - 1; setTab("case"); renderEditor(); }
  });

  // Save indicator
  onSaveStatus(setSaveIndicator);
}

/* ---------- Public init ---------- */
export function initUI() {
  renderStatusOptions();
  bindEvents();
  subscribe(render);
  render(getState());
  setView(ui.view);
  setTab(ui.tab);
  // Keep the settings helpers referenced so the optional AI endpoint can be configured later
  void getSettings; void saveSettings;
}

/* Small helper used by renderBullets and the bullet actions */
function getBulletsSafe(c) { return getBullets(c || {}); }
void getBulletsSafe; void plain;