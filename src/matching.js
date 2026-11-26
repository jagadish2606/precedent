// Pure logic: relevance scoring and conflict detection.
// No Forge imports here, so it can be unit-tested with `node --test`.

const STOPWORDS = new Set(
  ('a an and are as at be but by for from has have in into is it its of on or that the this to was we will with ' +
    'should would could can our us you your they them their not no do does did use using used make made new add ' +
    'update fix issue ticket story task bug work item please need needs want')
    .split(' ')
);

// Words too common in engineering tickets to show that a decision is related on their own.
const GENERIC = new Set(
  ('event events data service services system systems app apps user users team teams feature features ' +
    'faster fast slow better improve improved performance write writes read reads change changes internal ' +
    'support platform process flow page pages test tests')
    .split(' ')
);

export function tokenize(text = '') {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9+#.\- ]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[.\-]+|[.\-]+$/g, ''))
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
}

export function splitList(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  return String(value)
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

/**
 * Score how relevant a decision is to a piece of work.
 * work = { key, projectKey, text, labels: [] }
 */
export function scoreDecision(decision, work) {
  let score = 0;
  const reasons = [];
  const linked = splitList(decision.issueKeys).map((k) => k.toUpperCase());

  if (work.key && linked.includes(work.key.toUpperCase())) {
    score += 10;
    reasons.push(`linked to ${work.key}`);
  }
  const workText = ` ${String(work.text || '').toLowerCase()} ${(work.labels || []).join(' ').toLowerCase()} `;
  const workTokens = new Set([...tokenize(work.text), ...(work.labels || []).map((l) => l.toLowerCase())]);

  // A tag counts when the work contains it as a whole word or phrase ("react native", "feature flags").
  const tags = splitList(decision.tags).map((t) => t.toLowerCase());
  const tagHits = tags.filter((t) => {
    if (GENERIC.has(t)) return false;
    return t.includes(' ') ? workText.includes(` ${t} `) || workText.includes(` ${t}`) : workTokens.has(t);
  });

  const decisionTokens = new Set(tokenize(`${decision.title} ${decision.statement}`));
  const overlap = [...decisionTokens].filter((t) => workTokens.has(t) && !GENERIC.has(t) && !tagHits.includes(t));

  // Topic evidence: what the work and the decision are actually about.
  let topic = 3 * tagHits.length + overlap.length;
  if (tagHits.length) reasons.push(`mentions ${tagHits.join(', ')}`);
  else if (overlap.length) reasons.push(`shares terms: ${overlap.slice(0, 4).join(', ')}`);

  score += topic;
  // Same project is only a tie-breaker: it never makes an unrelated decision relevant.
  if (topic > 0 && work.projectKey && decision.projectKey && work.projectKey === decision.projectKey) {
    score += 1;
    reasons.push(`same project ${work.projectKey}`);
  }

  return { score, reasons };
}

export function rankDecisions(decisions, work, { min = 3, limit = 8 } = {}) {
  return decisions
    .filter((d) => d.status !== 'superseded')
    .map((d) => ({ ...d, ...scoreDecision(d, work) }))
    .filter((d) => d.score >= min)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

// Phrases that signal a decision ruled something OUT, e.g. "not MongoDB", "instead of Kafka", "avoid Redis".
const REJECT_PATTERNS = [
  /\b(?:not|never|no longer|instead of|rather than|avoid|avoiding|reject(?:ed|ing)?|ban(?:ned)?|deprecate[ds]?|drop(?:ped)?|stop using|don't use|do not use|rul(?:e|ed|ing) out|exclud(?:e|ed|ing)|without)\s+(?:use\s+|using\s+)?([a-z0-9+#.\-]+(?:\s+[a-z0-9+#.\-]+)?)/gi,
  // "MongoDB is ruled out", "Flutter was rejected"
  /\b([a-z0-9+#.\-]+)\s+(?:is|was|are|were|stays|remains)\s+(?:ruled out|rejected|banned|not allowed|deprecated|out of scope)/gi,
];

// Phrases that signal the new work moves TOWARD something.
const ADOPT_PATTERNS = /\b(?:migrate|move|moving|switch|switching|adopt|introduce|use|using|replace\s+\w+\s+with|rewrite\s+(?:\w+\s+)?in|port\s+(?:\w+\s+)?to|to)\b/i;

export function rejectedTerms(decisionText = '') {
  const terms = new Set();
  for (const pattern of REJECT_PATTERNS) {
    pattern.lastIndex = 0;
    let m;
    while ((m = pattern.exec(decisionText)) !== null) {
      tokenize(m[1]).forEach((t) => terms.add(t));
    }
  }
  return [...terms];
}

/**
 * Heuristic conflict check. The Rovo agent does the nuanced judgement;
 * this gives the issue panel a fast, explainable first pass.
 */
export function assessConflict(decision, workText) {
  const text = String(workText || '').toLowerCase();
  const rejected = rejectedTerms(`${decision.statement} ${decision.rationale || ''}`);
  const hits = rejected.filter((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));

  if (hits.length && ADOPT_PATTERNS.test(text)) {
    return {
      verdict: 'possible-conflict',
      evidence: `This work mentions ${hits.join(', ')}, which decision ${decision.ref} ruled out: "${decision.statement}"`,
    };
  }
  if (hits.length) {
    return {
      verdict: 'review',
      evidence: `Mentions ${hits.join(', ')}, which decision ${decision.ref} ruled out. Check whether this changes the decision.`,
    };
  }
  return { verdict: 'clear', evidence: `Nothing in this work contradicts ${decision.ref}.` };
}

const DECISION_CUES =
  /\b(?:we (?:agreed|decided|chose|will|won't|will not)|decided(?:\s*:)?|agreed to|decision\s*:|is ruled out|ruled out|going forward we)\b/i;

/**
 * Find decision-like statements in page text (meeting notes, design docs).
 * Lines under a "Decisions" heading count; elsewhere a line needs a decision cue.
 * Open questions and action items are skipped.
 */
export function extractDecisionStatements(text = '', limit = 10) {
  const lines = String(text).split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const out = [];
  let section = '';
  for (const line of lines) {
    if (line.length <= 40 && !/[.!?]$/.test(line)) {
      section = line.toLowerCase();
      continue;
    }
    if (/question|action item|todo|next step/.test(section)) continue;
    if (/\?\s*$/.test(line)) continue;
    if (section.startsWith('decision') || DECISION_CUES.test(line)) {
      out.push(line.length > 280 ? `${line.slice(0, 277)}...` : line);
    }
    if (out.length >= limit) break;
  }
  return out;
}

/** Flatten Atlassian Document Format (ADF) to plain text. */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  // Smart links (Jira work items, pages) carry no text, only a URL.
  if (['inlineCard', 'blockCard', 'embedCard'].includes(node.type)) {
    const url = node.attrs?.url || '';
    const key = url.match(/\/browse\/([A-Z][A-Z0-9_]+-\d+)/);
    return key ? key[1] : url;
  }
  const inner = (node.content || []).map(adfToText).join(node.type === 'doc' ? '\n' : '');
  return ['paragraph', 'heading', 'listItem'].includes(node.type) ? `${inner}\n` : inner;
}
