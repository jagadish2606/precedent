import api, { route } from '@forge/api';
import { adfToText } from './matching.js';

/**
 * Load the context of a Jira work item as the current user:
 * summary, description, labels, parent (epic) and linked work items.
 *
 * Teamwork Graph (TWG) enrichment is layered on in twg.js; this REST path is the
 * reliable baseline that works on every site.
 */
export async function loadIssueContext(issueKey) {
  if (!issueKey) return null;
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels,project,parent,issuelinks,status`);
  if (!res.ok) {
    console.warn(`Could not load ${issueKey}: ${res.status}`);
    return null;
  }
  const issue = await res.json();
  const f = issue.fields || {};
  const links = (f.issuelinks || [])
    .map((l) => l.outwardIssue || l.inwardIssue)
    .filter(Boolean)
    .map((i) => ({ key: i.key, summary: i.fields?.summary }));
  const parent = f.parent ? { key: f.parent.key, summary: f.parent.fields?.summary } : null;

  const text = [f.summary, adfToText(f.description), parent?.summary, ...links.map((l) => l.summary)]
    .filter(Boolean)
    .join('\n');

  return {
    id: issue.id,
    key: issue.key,
    projectKey: f.project?.key,
    summary: f.summary,
    status: f.status?.name,
    labels: f.labels || [],
    parent,
    links,
    // Keys whose decisions should also count as "linked" to this work item.
    relatedKeys: [issue.key, parent?.key, ...links.map((l) => l.key)].filter(Boolean),
    text,
  };
}

/**
 * Load a Confluence page (or blog post) as the current user, as plain text.
 * Used by the agent to find decisions in meeting notes and design docs.
 */
export async function loadConfluencePage(contentId, resourceType = 'page') {
  if (!contentId) return null;
  const res =
    resourceType === 'blog' || resourceType === 'blogpost'
      ? await api.asUser().requestConfluence(route`/wiki/api/v2/blogposts/${contentId}?body-format=atlas_doc_format`)
      : await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${contentId}?body-format=atlas_doc_format`);
  if (!res.ok) {
    console.warn(`Could not load Confluence content ${contentId}: ${res.status}`);
    return null;
  }
  const page = await res.json();
  let adf = page.body?.atlas_doc_format?.value;
  try {
    adf = typeof adf === 'string' ? JSON.parse(adf) : adf;
  } catch {
    adf = null;
  }
  const base = page._links?.base || '';
  return {
    id: page.id,
    title: page.title,
    url: page._links?.webui ? `${base}${page._links.webui}` : null,
    text: adfToText(adf).replace(/\n{3,}/g, '\n\n').trim(),
  };
}

export async function currentUser() {
  const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
  if (!res.ok) return null;
  const me = await res.json();
  return { accountId: me.accountId, displayName: me.displayName };
}
