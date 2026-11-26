import { sql, migrationRunner } from '@forge/sql';

const CREATE_DECISIONS = `CREATE TABLE IF NOT EXISTS decisions (
  id INT PRIMARY KEY AUTO_INCREMENT,
  title VARCHAR(200) NOT NULL,
  statement TEXT NOT NULL,
  rationale TEXT,
  owner_account_id VARCHAR(128),
  owner_name VARCHAR(200),
  project_key VARCHAR(32),
  issue_keys VARCHAR(1000),
  tags VARCHAR(500),
  source_url VARCHAR(1000),
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  superseded_by INT,
  decided_at DATE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
)`;

// v002/v003: a stable, human-friendly number per decision (D-1, D-2, ...).
// The database's own auto-increment ids jump in large steps, and Rovo may save
// several decisions in parallel, so numbers are assigned once and kept unique.
const migrations = migrationRunner
  .enqueue('v001_create_decisions', CREATE_DECISIONS)
  .enqueue('v002_add_seq', 'ALTER TABLE decisions ADD COLUMN seq INT NULL')
  .enqueue('v003_unique_seq', 'CREATE UNIQUE INDEX idx_decisions_seq ON decisions (seq)');

let migrated = false;
export async function ensureSchema() {
  if (migrated) return;
  await migrations.run();
  await backfillSeq();
  migrated = true;
}

const NEXT_SEQ = `UPDATE decisions SET seq = (SELECT m FROM (SELECT COALESCE(MAX(seq), 0) + 1 AS m FROM decisions) t)
  WHERE id = ? AND seq IS NULL`;

async function assignSeq(id) {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      await sql.prepare(NEXT_SEQ).bindParams(id).execute();
      break;
    } catch (e) {
      // Another decision took the same number at the same moment: wait a little and retry.
      if (!/duplicate/i.test(`${e?.message} ${e?.debug?.message || ''} ${e?.debug?.code || ''}`)) throw e;
      await new Promise((r) => setTimeout(r, 40 + Math.random() * 120));
    }
  }
  const res = await sql.prepare('SELECT seq FROM decisions WHERE id = ?').bindParams(id).execute();
  return rows(res)[0]?.seq ?? null;
}

async function backfillSeq() {
  const res = await sql.prepare('SELECT id FROM decisions WHERE seq IS NULL ORDER BY id').execute();
  for (const r of rows(res)) await assignSeq(r.id);
}

function rows(result) {
  return result?.rows ?? [];
}

export function toDecision(r) {
  return {
    id: r.id,
    ref: `D-${r.seq ?? r.id}`,
    title: r.title,
    statement: r.statement,
    rationale: r.rationale,
    owner: r.owner_name,
    ownerAccountId: r.owner_account_id,
    projectKey: r.project_key,
    issueKeys: r.issue_keys,
    tags: r.tags,
    sourceUrl: r.source_url,
    status: r.status,
    supersededBy: r.superseded_by,
    decidedAt: r.decided_at ? String(r.decided_at).slice(0, 10) : null,
  };
}

export async function allDecisions() {
  await ensureSchema();
  const res = await sql.prepare('SELECT d.* FROM decisions d ORDER BY d.decided_at DESC, d.id DESC LIMIT 500').execute();
  return rows(res).map(toDecision);
}

export async function recentDecisions(projectKey, limit = 10) {
  await ensureSchema();
  // LIMIT can't be a bound parameter in Forge SQL, so inline a clamped integer.
  const n = Math.max(1, Math.min(50, Number.parseInt(limit, 10) || 10));
  const res = projectKey
    ? await sql
        .prepare(`SELECT d.* FROM decisions d WHERE d.project_key = ? ORDER BY d.created_at DESC, d.id DESC LIMIT ${n}`)
        .bindParams(projectKey)
        .execute()
    : await sql.prepare(`SELECT d.* FROM decisions d ORDER BY d.created_at DESC, d.id DESC LIMIT ${n}`).execute();
  return rows(res).map(toDecision);
}

export async function insertDecision(d) {
  await ensureSchema();
  const res = await sql
    .prepare(
      `INSERT INTO decisions (title, statement, rationale, owner_account_id, owner_name, project_key, issue_keys, tags, source_url, status, decided_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
    )
    .bindParams(
      d.title,
      d.statement,
      d.rationale || null,
      d.ownerAccountId || null,
      d.ownerName || null,
      d.projectKey || null,
      d.issueKeys || null,
      d.tags || null,
      d.sourceUrl || null,
      d.decidedAt || new Date().toISOString().slice(0, 10)
    )
    .execute();
  const direct = res?.rows?.insertId ?? res?.rows?.[0]?.insertId ?? res?.insertId;
  if (direct) return Number(direct);
  // Fallback: read back the row we just wrote.
  const back = await sql
    .prepare('SELECT id FROM decisions WHERE title = ? AND statement = ? ORDER BY id DESC LIMIT 1')
    .bindParams(d.title, d.statement)
    .execute();
  return rows(back)[0]?.id ?? null;
}

export async function sequenceOf(id) {
  return id ? assignSeq(id) : null;
}

export async function supersede(id, byId) {
  await ensureSchema();
  await sql.prepare("UPDATE decisions SET status = 'superseded', superseded_by = ? WHERE id = ?").bindParams(byId, id).execute();
}

export async function countDecisions() {
  await ensureSchema();
  const res = await sql.prepare('SELECT COUNT(*) AS n FROM decisions').execute();
  return Number(rows(res)[0]?.n ?? 0);
}

export async function clearDecisions() {
  await ensureSchema();
  await sql.prepare('DELETE FROM decisions').execute();
}
