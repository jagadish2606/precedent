import Resolver from '@forge/resolver';
import { allDecisions, recentDecisions, insertDecision, countDecisions, ensureSchema, sequenceOf, clearDecisions } from './db.js';
import { loadIssueContext, loadConfluencePage } from './context.js';
import { rankDecisions, assessConflict, splitList, extractDecisionStatements } from './matching.js';
import { pagesLinkingWorkItem } from './twg.js';
import { SAMPLE_DECISIONS } from './sample-data.js';

// ---------------------------------------------------------------------------
// Shared core: every surface (issue panel, Rovo agent, MCP tools) calls these.
// ---------------------------------------------------------------------------

async function workFrom({ issueKey, text }) {
  if (issueKey) {
    const ctx = await loadIssueContext(issueKey);
    if (ctx) return ctx;
  }
  return { key: null, projectKey: null, labels: [], relatedKeys: [], text: text || '' };
}

function withLinkBoost(decisions, work) {
  // A decision linked to the item's parent or linked items counts as linked to the item.
  const related = new Set((work.relatedKeys || []).map((k) => k.toUpperCase()));
  return decisions.map((d) => {
    const keys = splitList(d.issueKeys).map((k) => k.toUpperCase());
    return keys.some((k) => related.has(k)) && work.key ? { ...d, issueKeys: `${d.issueKeys},${work.key}` } : d;
  });
}

export async function coreFind({ issueKey, query }) {
  const work = await workFrom({ issueKey, text: query });
  if (query && issueKey) work.text = `${work.text}\n${query}`;
  const decisions = withLinkBoost(await allDecisions(), work);
  const ranked = rankDecisions(decisions, work);
  return { work: summarizeWork(work), decisions: ranked };
}

export async function coreCheck({ issueKey, proposal }) {
  const work = await workFrom({ issueKey, text: proposal });
  if (proposal && issueKey) work.text = `${work.text}\n${proposal}`;
  const decisions = withLinkBoost(await allDecisions(), work);
  const ranked = rankDecisions(decisions, work, { min: 2 });
  const results = ranked.map((d) => ({ ...d, ...assessConflict(d, work.text) }));
  const order = { 'possible-conflict': 0, review: 1, clear: 2 };
  results.sort((a, b) => order[a.verdict] - order[b.verdict] || b.score - a.score);
  const overall = results.some((r) => r.verdict === 'possible-conflict')
    ? 'possible-conflict'
    : results.some((r) => r.verdict === 'review')
      ? 'review'
      : 'clear';
  return { work: summarizeWork(work), overall, results };
}

export async function coreLog(input, { projectKey, sample = false } = {}) {
  // Precedent stores no personal data: no account ids or real names. Only the
  // fictional sample decisions carry an owner label.
  const id = await insertDecision({
    title: String(input.title).slice(0, 200),
    statement: input.statement,
    rationale: input.rationale,
    issueKeys: splitList(input.issueKeys).join(','),
    tags: splitList(input.tags).join(', '),
    sourceUrl: input.sourceUrl,
    projectKey: input.projectKey || projectKey || splitList(input.issueKeys)[0]?.split('-')[0] || null,
    ownerAccountId: null,
    ownerName: sample ? input.ownerName : null,
    decidedAt: input.decidedAt,
  });
  const seq = id ? await sequenceOf(id) : null;
  return { id, ref: id ? `D-${seq ?? id}` : null, title: input.title };
}

// What actions return to Rovo and MCP clients: no account ids, so the agent quotes owner names as text.
function publicDecision(d) {
  const { ownerAccountId, ...rest } = d;
  return rest;
}

/**
 * Connected context from Teamwork Graph: Confluence pages that link to this work item,
 * the decision statements on them, and whether those were logged yet.
 */
export async function coreLinkedPages(work, cloudId, decisions) {
  if (!work?.id) return { pages: [], note: null };
  const { pageIds, note } = await pagesLinkingWorkItem(cloudId, work.id);
  const pages = [];
  for (const id of pageIds.slice(0, 5)) {
    const page = await loadConfluencePage(id).catch(() => null);
    if (!page) continue;
    const statements = extractDecisionStatements(page.text);
    const logged = decisions.filter((d) => d.sourceUrl && d.sourceUrl.includes(`/pages/${id}`));
    pages.push({
      id,
      title: page.title,
      url: page.url,
      decisionStatements: statements,
      loggedRefs: logged.map((d) => d.ref),
      unlogged: Math.max(0, statements.length - logged.length),
    });
  }
  return { pages, note };
}

function summarizeWork(work) {
  return { key: work.key, summary: work.summary, projectKey: work.projectKey, parent: work.parent?.key || null };
}

const ISSUE_KEY = /\b([A-Z][A-Z0-9_]+-\d+)\b/;

function issueKeyFrom(payload) {
  const explicit = payload?.issueKey && ISSUE_KEY.exec(String(payload.issueKey).toUpperCase());
  if (explicit) return explicit[1];
  const jira = payload?.context?.jira;
  if (!jira) return null;
  // The documented context sometimes carries a numeric issueKey; the URL always has the real key.
  if (typeof jira.issueKey === 'string' && ISSUE_KEY.test(jira.issueKey)) return jira.issueKey;
  const fromUrl = jira.url && ISSUE_KEY.exec(jira.url);
  return fromUrl ? fromUrl[1] : null;
}

function confluenceFrom(payload) {
  const c = payload?.context?.confluence;
  return c ? { contentId: c.contentId, resourceType: c.resourceType, url: c.url, spaceKey: c.spaceKey } : null;
}

// ---------------------------------------------------------------------------
// Rovo actions (also exposed as MCP tools by the rovo:mcp module)
// Every action catches its own errors, logs them for `forge logs`, and returns
// { ok: false, error } so the agent can tell the user plainly what failed.
// ---------------------------------------------------------------------------

function safe(name, fn) {
  return async (payload, context) => {
    try {
      const result = await fn(payload, context);
      return { ok: !result?.error, ...result };
    } catch (e) {
      console.error(`[precedent] ${name} failed:`, e?.message, e?.debug || e?.code || '', e?.stack);
      return { ok: false, error: `${name} failed: ${e?.message || 'unknown error'}. Nothing was saved or changed.` };
    }
  };
}

async function findDecisionsImpl(payload) {
  const result = await coreFind({ issueKey: issueKeyFrom(payload), query: payload?.query });
  const out = { ...result, decisions: result.decisions.map(publicDecision) };
  if (!out.decisions.length) {
    return { message: 'No related decisions found in the Precedent log.', ...out };
  }
  return out;
}

async function checkConflictImpl(payload) {
  const issueKey = issueKeyFrom(payload);
  if (!issueKey && !payload?.proposal) {
    return { error: 'Give a Jira work item key or describe the proposed change.' };
  }
  const result = await coreCheck({ issueKey, proposal: payload?.proposal });
  let linkedPages = [];
  if (issueKey) {
    const work = await loadIssueContext(issueKey);
    const linked = await coreLinkedPages(work, payload?.context?.cloudId, await allDecisions());
    linkedPages = linked.pages;
  }
  // From Teamwork Graph: decisions written on Confluence pages that link to this work item
  // but are not in the log yet. They count as decisions even before anyone logs them.
  const notLoggedYet = linkedPages
    .filter((p) => p.unlogged > 0)
    .map((p) => ({
      page: p.title,
      pageId: p.id,
      url: p.url,
      statements: p.loggedRefs.length ? p.decisionStatements.slice(-p.unlogged) : p.decisionStatements,
    }));
  return {
    reportFirst: notLoggedYet.length
      ? `Besides the logged decisions, ${notLoggedYet.length} linked Confluence page(s) contain decisions that are not logged yet. Report them in a "Not logged yet" section and offer to log them.`
      : undefined,
    notLoggedYet,
    ...result,
    results: result.results.map(publicDecision),
    linkedPages,
  };
}

async function logDecisionImpl(payload) {
  if (!payload?.title || !payload?.statement) {
    return { error: 'A decision needs at least a title and a statement.' };
  }
  const issueKey = issueKeyFrom(payload);
  const issueKeys = [payload.issueKeys, issueKey].filter(Boolean).join(',');
  // Logged from a Confluence page: link the decision back to where it was made.
  const sourceUrl = payload.sourceUrl || confluenceFrom(payload)?.url || payload?.context?.jira?.url || null;
  const saved = await coreLog({ ...payload, issueKeys, sourceUrl });
  if (!saved.id) {
    return { error: `The decision "${payload.title}" could not be confirmed as saved. Do not report an id.` };
  }
  return { message: `Logged ${saved.ref}: ${saved.title}`, sourceUrl, issueKeys, ...saved };
}

async function readPageImpl(payload) {
  const here = confluenceFrom(payload);
  const contentId = payload?.pageId || here?.contentId;
  if (!contentId) {
    return { error: 'Open a Confluence page first, or give its page id.' };
  }
  const page = await loadConfluencePage(contentId, payload?.pageId ? 'page' : here?.resourceType);
  if (!page) return { error: 'Could not read that page. Check that you have access to it.' };
  const MAX = 12000;
  return {
    pageId: page.id,
    title: page.title,
    url: page.url || here?.url,
    truncated: page.text.length > MAX,
    text: page.text.slice(0, MAX),
    instructions:
      'Find statements where the team decided something (chose, agreed, ruled out, will/won\'t). ' +
      'For each, draft title, statement, rationale and tags, show them to the user, and only call log-decision after they confirm. ' +
      'Pass this page url as sourceUrl and any Jira keys mentioned on the page as issueKeys.',
  };
}

async function listRecentImpl(payload) {
  const decisions = await recentDecisions(payload?.projectKey || null, 10);
  return { decisions: decisions.map(publicDecision) };
}

export const findDecisions = safe('find-decisions', findDecisionsImpl);
export const checkConflict = safe('check-conflict', checkConflictImpl);
export const logDecision = safe('log-decision', logDecisionImpl);
export const listRecent = safe('list-recent-decisions', listRecentImpl);
export const readPage = safe('read-page', readPageImpl);

// ---------------------------------------------------------------------------
// Issue panel resolver
// ---------------------------------------------------------------------------

const resolver = new Resolver();

resolver.define('getPanelData', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  try {
    const total = await countDecisions();
    const check = await coreCheck({ issueKey });
    let linked = { pages: [], note: null };
    try {
      const work = await loadIssueContext(issueKey);
      linked = await coreLinkedPages(work, context?.cloudId, await allDecisions());
    } catch (e) {
      console.warn('[precedent] linked pages failed:', e?.message);
    }
    return { ...check, total, linkedPages: linked.pages, graphNote: linked.note };
  } catch (e) {
    console.error('[precedent] panel failed:', e?.message, e?.debug || '', e?.stack);
    return { error: e?.message || 'unknown error', results: [], total: -1 };
  }
});

resolver.define('logDecision', async ({ payload, context }) => {
  const issueKey = context?.extension?.issue?.key;
  const projectKey = context?.extension?.project?.key;
  return coreLog({ ...payload, issueKeys: [payload.issueKeys, issueKey].filter(Boolean).join(',') }, { projectKey });
});

// Confluence page menu: prefill the form with the page title and any Jira keys on the page.
resolver.define('getPageDraft', async ({ context }) => {
  const contentId = context?.extension?.content?.id;
  const page = await loadConfluencePage(contentId, context?.extension?.content?.type);
  const keys = page ? [...new Set((page.text.match(/\b[A-Z][A-Z0-9_]+-\d+\b/g) || []))].slice(0, 10) : [];
  return { title: page?.title || '', url: page?.url || context?.extension?.location || '', issueKeys: keys.join(', ') };
});

// Jira admin page: wipe the log and reload the sample decisions (demo prep, judges).
resolver.define('resetToSampleData', async () => {
  await clearDecisions();
  for (const d of SAMPLE_DECISIONS) {
    await coreLog(d, { sample: true });
  }
  return { loaded: SAMPLE_DECISIONS.length, total: await countDecisions() };
});

resolver.define('getStats', async () => ({ total: await countDecisions() }));

resolver.define('loadSampleData', async ({ context }) => {
  if ((await countDecisions()) > 0) return { loaded: 0 };
  const projectKey = context?.extension?.project?.key || null;
  for (const d of SAMPLE_DECISIONS) {
    await coreLog({ ...d, projectKey }, { sample: true });
  }
  return { loaded: SAMPLE_DECISIONS.length };
});

export const resolverHandler = resolver.getDefinitions();

// ---------------------------------------------------------------------------
// Scheduled trigger: make sure the schema exists right after install.
// ---------------------------------------------------------------------------

export async function runMigrations() {
  await ensureSchema();
  return { statusCode: 200 };
}
