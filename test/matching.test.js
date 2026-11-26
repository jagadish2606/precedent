import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankDecisions, assessConflict, rejectedTerms, adfToText, extractDecisionStatements } from '../src/matching.js';
import { SAMPLE_DECISIONS } from '../src/sample-data.js';

// The Postgres decision is captured live from meeting notes in the demo, so tests define it here.
const POSTGRES = {
  title: 'Billing stays on Postgres',
  statement: 'Billing data and billing events stay on Postgres. We will not use MongoDB for billing.',
  rationale: 'We need multi-row transactions for invoices and refunds.',
  tags: 'postgres, mongodb, billing, database',
};
const decisions = [POSTGRES, ...SAMPLE_DECISIONS].map((d, i) => ({ ...d, id: i + 1, ref: `D-${i + 1}`, status: 'active', issueKeys: '' }));

test('rejected terms are extracted from decision statements', () => {
  assert.ok(rejectedTerms('We will not use MongoDB for billing.').includes('mongodb'));
  assert.ok(rejectedTerms('Rather than Flutter, we invest in shared components.').includes('flutter'));
  assert.ok(rejectedTerms('Stop using direct webhooks between internal services.').includes('direct'));
});

test('a ticket moving billing events to MongoDB is flagged against the Postgres decision', () => {
  const work = { key: 'BILL-42', text: 'Move billing events to MongoDB for faster writes', labels: [] };
  const ranked = rankDecisions(decisions, work);
  assert.equal(ranked[0].title, 'Billing stays on Postgres');
  const verdict = assessConflict(ranked[0], work.text);
  assert.equal(verdict.verdict, 'possible-conflict');
});

test('a ticket that agrees with a decision is clear', () => {
  const work = { key: 'BILL-43', text: 'Add an index to the Postgres billing invoices table', labels: [] };
  const ranked = rankDecisions(decisions, work);
  assert.equal(ranked[0].title, 'Billing stays on Postgres');
  assert.equal(assessConflict(ranked[0], work.text).verdict, 'clear');
});

test('unrelated work matches nothing', () => {
  const work = { key: 'WEB-1', text: 'Change the footer copyright year', labels: [] };
  assert.equal(rankDecisions(decisions, work).length, 0);
});

test('explicitly linked decisions rank first', () => {
  const linked = decisions.map((d) => (d.title.startsWith('Retain logs') ? { ...d, issueKeys: 'OPS-9' } : d));
  const ranked = rankDecisions(linked, { key: 'OPS-9', text: 'Tidy up dashboards', labels: [] });
  assert.equal(ranked[0].title, 'Retain logs for 30 days');
});

test('a common word like "events" alone does not make a decision related', () => {
  const work = { key: 'PLAT-2', projectKey: 'PLAT', text: 'Move billing events to MongoDB for faster writes', labels: [] };
  const withProject = decisions.map((d) => ({ ...d, projectKey: 'PLAT' }));
  const titles = rankDecisions(withProject, work).map((d) => d.title);
  assert.ok(titles.includes('Billing stays on Postgres'));
  assert.ok(!titles.includes('Kafka for service-to-service events'));
});

test('multi-word tags match as phrases', () => {
  const work = { key: 'MOB-1', text: 'Prototype the settings screen in React Native', labels: [] };
  assert.equal(rankDecisions(decisions, work)[0].title, 'Mobile app stays React Native');
});

test('"ruling out X" and "X is ruled out" count as rejecting X', () => {
  assert.ok(rejectedTerms('Partition the table by month, ruling out MongoDB for billing.').includes('mongodb'));
  assert.ok(rejectedTerms('MongoDB is ruled out for billing.').includes('mongodb'));
  const d = { ref: 'D-8', statement: 'Keep billing events on Postgres, ruling out MongoDB for billing.' };
  assert.equal(assessConflict(d, 'Move billing events to MongoDB for faster writes').verdict, 'possible-conflict');
});

test('decision statements are pulled from meeting notes, skipping open questions', () => {
  const notes = [
    'Discussion',
    'Arjun proposed moving billing events to MongoDB for faster writes.',
    'Decisions',
    'We agreed to keep billing events on Postgres and partition the billing_events table by month.',
    'We decided to send ledger updates through Kafka instead of synchronous webhooks.',
    'Open questions',
    'Should the mobile app read billing history directly, or through the API gateway?',
    'Action items',
    'Priya: write the partitioning migration',
  ].join('\n');
  const found = extractDecisionStatements(notes);
  assert.equal(found.length, 2);
  assert.match(found[0], /Postgres/);
  assert.ok(!found.some((f) => /mobile app/.test(f)));
});

test('ADF descriptions flatten to text', () => {
  const adf = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Use MongoDB' }] }] };
  assert.match(adfToText(adf), /Use MongoDB/);
});

test('adfToText keeps Jira smart links as issue keys', () => {
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Follow-up on ' },
    { type: 'inlineCard', attrs: { url: 'https://x.atlassian.net/browse/PLAT-33510' } },
    { type: 'text', text: ': reads broke.' },
  ] }] };
  assert.match(adfToText(doc), /Follow-up on PLAT-33510: reads broke\./);
});
