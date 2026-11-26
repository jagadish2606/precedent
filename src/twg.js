import api from '@forge/api';

// Persisted Cypher query registered for this app with Teamwork Graph:
//   MATCH (page:ConfluencePage)-[:content_entity_links_entity]->(item:JiraWorkItem {ari: $issueAri})
//   RETURN collect(distinct page) as pages
// Apps can't send raw Cypher at request time, so the query is registered once and called by key.
export const PAGES_LINKING_WORK_ITEM = 'ab6da4b0-f1dd-4092-9f6b-14bca17a521f';

const OPERATION = 'precedent_linkedPages';
const QUERY = `query ${OPERATION}($queryKey: String!, $queryParams: CypherRequestParams) {
  customQuery(queryKey: $queryKey, queryParams: $queryParams, first: 25) {
    edges {
      node {
        columns {
          key
          value {
            __typename
            ... on CypherQueryResultListNode { nodes { id } }
            ... on CypherQueryResultNode { id }
          }
        }
      }
    }
  }
}`;

const PAGE_ARI = /^ari:cloud:confluence:[^:]+:page\/(\d+)$/;

/**
 * Confluence pages that link to a Jira work item, from Teamwork Graph, as the current user.
 * Never throws: returns { pageIds, note } so callers can explain a partial answer.
 */
export async function pagesLinkingWorkItem(cloudId, issueId) {
  if (!cloudId || !issueId) return { pageIds: [], note: 'Teamwork Graph skipped: missing site or work item id.' };
  const issueAri = `ari:cloud:jira:${cloudId}:issue/${issueId}`;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await api
        .asUser()
        .requestTeamworkGraph(QUERY, { queryKey: PAGES_LINKING_WORK_ITEM, queryParams: { issueAri } }, OPERATION);
      const json = await res.json();
      // Teamwork Graph reports most failures as HTTP 200 with an errors array, so check the body.
      if (json?.errors?.length) {
        const code = json.errors[0]?.extensions?.code || json.errors[0]?.extensions?.classification || '';
        const message = json.errors[0]?.message || 'unknown error';
        const retryable = /RATE_LIMIT|THROTTL|STORAGE_UNAVAILABLE|QUERY_NOT_FOUND|5\d\d/i.test(`${code} ${message}`);
        console.warn(`[precedent] Teamwork Graph error (${code}): ${message}`);
        if (retryable && attempt < 2) {
          await new Promise((r) => setTimeout(r, 300 * 2 ** attempt + Math.random() * 200));
          continue;
        }
        return { pageIds: [], note: `Teamwork Graph unavailable (${code || 'error'}).` };
      }
      const ids = new Set();
      for (const edge of json?.data?.customQuery?.edges || []) {
        for (const col of edge?.node?.columns || []) {
          const nodes = col?.value?.nodes || (col?.value?.id ? [col.value] : []);
          for (const n of nodes) {
            const m = PAGE_ARI.exec(n?.id || '');
            if (m) ids.add(m[1]);
          }
        }
      }
      return { pageIds: [...ids], note: null };
    } catch (e) {
      console.warn('[precedent] Teamwork Graph call failed:', e?.message);
      if (attempt < 2) continue;
      return { pageIds: [], note: 'Teamwork Graph call failed.' };
    }
  }
  return { pageIds: [], note: 'Teamwork Graph call failed.' };
}
