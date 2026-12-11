/* ==========================================================================
   resume.js — derive concise, action-oriented resume bullets from a case
   study. Pure functions, no DOM access, so they are easy to test.
   ========================================================================== */

import { SECTIONS } from "./store.js";

const ACTION_VERBS = [
  "Led", "Built", "Designed", "Shipped", "Reduced", "Increased", "Automated",
  "Architected", "Delivered", "Launched", "Improved", "Migrated", "Implemented",
];

/** Strip markdown syntax so bullets read as plain text. */
export function plain(text = "") {
  return text
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*(?:[-*]|\d+[.)])\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Split a section into candidate sentences / list items. */
function candidates(text = "") {
  const items = text
    .split(/\n+/)
    .map(l => l.replace(/^\s*(?:[-*]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
  return items
    .flatMap(i => i.split(/(?<=[.!?])\s+(?=[A-Z])/))
    .map(plain)
    .filter(s => s.length > 20);
}

/** Make a candidate sentence read like a resume bullet. */
function toBullet(sentence) {
  let s = sentence.replace(/[.!?]+$/, "").trim();
  // Drop filler openers
  s = s.replace(/^(we|i|the team|our team)\s+(also\s+)?/i, "");
  // Ensure it starts with an action verb
  const startsWithVerb = ACTION_VERBS.some(v => s.toLowerCase().startsWith(v.toLowerCase()));
  if (!startsWithVerb) {
    s = s.charAt(0).toUpperCase() + s.slice(1);
    if (!/^(Built|Designed|Developed|Created|Owned|Managed|Led)\b/i.test(s)) {
      s = `Delivered ${s.charAt(0).toLowerCase()}${s.slice(1)}`;
    }
  } else {
    s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  // Keep it short
  if (s.length > 150) s = s.slice(0, 147).replace(/\s+\S*$/, "") + "…";
  return s + ".";
}

/** Prefer sentences that contain numbers / metrics. */
function score(sentence) {
  let v = 0;
  if (/\d/.test(sentence)) v += 3;
  if (/%|×|x\b|ms\b|seconds?|hours?/i.test(sentence)) v += 2;
  if (/\b(reduc|increas|improv|cut|grew|sav|launch|ship)/i.test(sentence)) v += 2;
  if (sentence.length < 40) v -= 1;
  return v;
}

/**
 * Generate draft bullets from a case study.
 * Prioritises the Outcomes and Solution sections, then Decisions.
 */
export function generateBullets(c, max = 5) {
  const order = ["outcomes", "solution", "decisions", "constraints", "context"];
  const pool = [];
  for (const id of order) {
    for (const s of candidates(c.sections[id])) pool.push({ text: s, from: id });
  }
  const ranked = pool
    .map(p => ({ ...p, score: score(p.text) }))
    .sort((a, b) => b.score - a.score);

  const seen = new Set();
  const out = [];
  for (const p of ranked) {
    const b = toBullet(p.text);
    const key = b.toLowerCase().slice(0, 40);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(b);
    if (out.length >= max) break;
  }

  if (!out.length && c.title) {
    out.push(`${ACTION_VERBS[0]} ${c.title.toLowerCase()}${c.role ? ` as ${c.role}` : ""}.`);
  }
  return out;
}

/** Short resume summary (2 sentences max) from the pitch and tags. */
export function generateSummary(c) {
  const parts = [];
  if (c.pitch) parts.push(plain(c.pitch).replace(/[.!?]+$/, "") + ".");
  if (c.tags?.length) {
    parts.push(`Built with ${c.tags.slice(0, 5).join(", ")}${c.role ? `, as ${c.role.toLowerCase()}` : ""}.`);
  }
  return parts.join(" ");
}

/** Word counter used by the editor. */
export function wordCount(text = "") {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Section ids in display order (re-exported for convenience). */
export const sectionOrder = SECTIONS.map(s => s.id);