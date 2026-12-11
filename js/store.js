/* ==========================================================================
   store.js — application state, persistence (localStorage), import/export
   ========================================================================== */

const STORAGE_KEY = "caseforge.v1";
export const SECTIONS = [
  { id: "context",   title: "Context & Problem",
    hint: "What was the situation? Who was affected and what was broken or missing?" },
  { id: "constraints", title: "Constraints & Goals",
    hint: "Budget, time, team, tech limits — and what success looked like." },
  { id: "solution",  title: "Solution & Architecture",
    hint: "How it works: architecture, workflow, key components. Use numbered steps for flows." },
  { id: "decisions", title: "Key Decisions & Trade-offs",
    hint: "Important choices you made, the alternatives, and why you picked this path." },
  { id: "outcomes",  title: "Outcomes, Learnings & Next",
    hint: "Measurable results, what you learned, and what you would improve next." },
];

const STATUSES = ["Draft", "In progress", "Shipped", "Archived"];

const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const now = () => new Date().toISOString();

export function emptyCase(overrides = {}) {
  const t = now();
  return {
    id: uid(),
    title: "Untitled case study",
    role: "",
    timeline: "",
    status: "Draft",
    tags: [],
    live: "",
    repo: "",
    demo: "",
    pitch: "",
    sections: Object.fromEntries(SECTIONS.map(s => [s.id, ""])),
    snapshot: { summary: "", bullets: "", auto: true },
    createdAt: t,
    updatedAt: t,
    ...overrides,
  };
}

function sampleCases() {
  return [
    emptyCase({
      title: "Realtime Inventory Sync Engine",
      role: "Lead Backend Engineer",
      timeline: "Jan 2024 – May 2024",
      status: "Shipped",
      tags: ["Node.js", "PostgreSQL", "Redis", "WebSockets", "Docker"],
      live: "https://example.com/inventory",
      repo: "https://github.com/example/inventory-sync",
      pitch: "Cut stock-mismatch incidents by 92% with an event-driven sync layer across 14 warehouses.",
      sections: {
        context: `Warehouse stock levels were updated in nightly batch jobs. Store front-ends often showed items as available that were already sold, causing **customer cancellations** and support load.

The team had 14 regional warehouses, each with its own inventory spreadsheet export.`,
        constraints: `- Must not add more than 50ms to checkout latency
- Could not replace the legacy ERP in this quarter
- Two engineers for four months

**Goal:** near-real-time stock accuracy (under 5 seconds) with zero data loss.`,
        solution: `The new sync engine consumes stock events from each warehouse and publishes deltas to clients.

1. Warehouse adapters push events to a durable queue
2. A consumer validates and de-duplicates by \`sku + warehouse + seq\`
3. The reconciled stock is written to PostgreSQL inside a transaction
4. Changes fan out to storefronts over WebSockets with Redis pub/sub

Inline code like \`ON CONFLICT DO UPDATE\` handles idempotent writes.`,
        decisions: `- **Event log over polling:** lower latency, but needed sequence handling for out-of-order events.
- **PostgreSQL over a dedicated stock DB:** team familiarity and transactional guarantees, at the cost of peak write throughput that we later sharded by warehouse.
- **Batch fallback kept:** a nightly full reconciliation as a safety net — it caught 3 drift bugs in the first month.`,
        outcomes: `- Stock mismatch incidents fell **92%** within two months of rollout
- Average stock freshness dropped from ~14 hours to under 4 seconds
- Checkout latency impact: +6ms p95

**Learned:** idempotency keys are cheaper to design upfront than to retrofit.

**Next:** add per-SKU backpressure and move the reconciliation job to a streaming window.`,
      },
    }),
    emptyCase({
      title: "Portfolio Site for a UX Designer",
      role: "Frontend Developer · Freelance",
      timeline: "Sep 2023 – Oct 2023",
      status: "Shipped",
      tags: ["HTML", "CSS", "JavaScript", "GSAP"],
      live: "https://example.com/portfolio",
      pitch: "A fast, accessible case-study site that raised inquiry rate by 3× for a freelance designer.",
      sections: {
        context: `The client's previous portfolio was a slow image gallery with no context for each project, so visitors bounced before reading anything.`,
        constraints: `Static hosting only, no CMS budget, Lighthouse accessibility score of 95+ required.`,
        solution: `1. Content lives in plain JSON files
2. Pages are rendered client-side with lazy-loaded media
3. Motion uses GSAP ScrollTrigger, disabled for reduced-motion users`,
        decisions: `- **Static over a CMS:** cheaper to host, and the client updates JSON in any editor.
- **GSAP over CSS-only animation:** more control over scroll timing, with a reduced-motion fallback.`,
        outcomes: `- Contact inquiries up **3×** in the first quarter
- Lighthouse accessibility: 97

**Learned:** a short written context paragraph per project does more than a bigger hero image.`,
      },
    }),
  ];
}

const defaultState = () => {
  const cases = sampleCases();
  return { version: 1, activeId: cases[0].id, cases };
};

/* ---------- Store ---------- */
const listeners = new Set();
let state = load();
let saveTimer = null;
const saveStatusListeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.cases)) return defaultState();
    return normalize(parsed);
  } catch {
    return defaultState();
  }
}

function normalize(data) {
  const cases = data.cases.map(c => {
    const base = emptyCase();
    return {
      ...base, ...c,
      tags: Array.isArray(c.tags) ? c.tags : [],
      sections: { ...base.sections, ...(c.sections || {}) },
      snapshot: { ...base.snapshot, ...(c.snapshot || {}) },
    };
  });
  const activeId = cases.some(c => c.id === data.activeId) ? data.activeId : cases[0]?.id ?? null;
  return { version: 1, activeId, cases };
}

export function getState() { return state; }
export function getActive() { return state.cases.find(c => c.id === state.activeId) || null; }
export function getStatuses() { return STATUSES; }

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function onSaveStatus(fn) { saveStatusListeners.add(fn); return () => saveStatusListeners.delete(fn); }

function emit() { listeners.forEach(fn => fn(state)); }
function setSaveStatus(s, msg) { saveStatusListeners.forEach(fn => fn(s, msg)); }

function persist() {
  setSaveStatus("pending");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      setSaveStatus("saved");
    } catch (err) {
      setSaveStatus("error", "Storage full");
    }
  }, 350);
}

function commit(mutator, { silent = false } = {}) {
  mutator(state);
  if (!silent) emit();
  persist();
}

export function setActive(id) {
  if (!state.cases.some(c => c.id === id)) return;
  commit(s => { s.activeId = id; });
}

export function createCase(overrides = {}) {
  const c = emptyCase(overrides);
  commit(s => { s.cases.unshift(c); s.activeId = c.id; });
  return c;
}

export function updateActive(patch) {
  const c = getActive();
  if (!c) return;
  commit(s => {
    const target = s.cases.find(x => x.id === c.id);
    Object.assign(target, patch, { updatedAt: now() });
    if (patch.sections) target.sections = { ...target.sections, ...patch.sections };
    if (patch.snapshot) target.snapshot = { ...target.snapshot, ...patch.snapshot };
  });
}

export function updateSection(sectionId, text) {
  const c = getActive();
  if (!c) return;
  commit(s => {
    const target = s.cases.find(x => x.id === c.id);
    target.sections[sectionId] = text;
    target.updatedAt = now();
  }, { silent: false });
}

export function duplicateActive() {
  const c = getActive();
  if (!c) return null;
  const copy = JSON.parse(JSON.stringify(c));
  copy.id = uid();
  copy.title = `${c.title} (copy)`;
  copy.createdAt = copy.updatedAt = now();
  commit(s => {
    const idx = s.cases.findIndex(x => x.id === c.id);
    s.cases.splice(idx + 1, 0, copy);
    s.activeId = copy.id;
  });
  return copy;
}

export function deleteActive() {
  const c = getActive();
  if (!c) return;
  commit(s => {
    const idx = s.cases.findIndex(x => x.id === c.id);
    s.cases.splice(idx, 1);
    s.activeId = s.cases[idx]?.id ?? s.cases[idx - 1]?.id ?? null;
  });
}

/* ---------- Import / export ---------- */
export function exportJSON() {
  return JSON.stringify({ app: "CaseForge", exportedAt: now(), ...state }, null, 2);
}

export function importJSON(text) {
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.cases)) throw new Error("Not a CaseForge backup");
  const next = normalize(data);
  commit(s => { s.cases = next.cases; s.activeId = next.activeId; });
  return next.cases.length;
}

/* ---------- Settings (stored separately) ---------- */
const SETTINGS_KEY = "caseforge.settings.v1";
export function getSettings() {
  try { return { endpoint: "", apiKey: "", ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") }; }
  catch { return { endpoint: "", apiKey: "" }; }
}
export function saveSettings(s) { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); }