# Precedent

**Your team's decisions, remembered. Precedent warns you when new work contradicts something you already decided.**

A Forge app for Jira, Confluence and Rovo, built for Codegeist 2026.

![Architecture](docs/architecture.svg)

## The problem

Teams decide things in meetings and write them down on Confluence pages ("billing data is only read through the Billing API", "we're ruling out MongoDB"). Three months later someone opens a Jira ticket that quietly undoes the decision, and nobody notices until it breaks. The decision existed; it just wasn't in front of the person doing the work.

## What Precedent does

| Where | What you get |
| --- | --- |
| **Jira work item panel** | Checks the ticket against the team's decision log. Shows **Possible conflict** / **Review** decisions with the evidence, date and source link, and lists consistent decisions as compact rows. |
| **Linked Confluence pages** (Teamwork Graph) | The panel also finds Confluence pages that link to the ticket and tells you how many decisions on them are **not logged yet**, with a one-click **Log with Precedent**. |
| **Confluence page action** | *Log a decision (Precedent)* from any page: a prefilled form (title, page link and the Jira keys on the page), or **Let Precedent find them** to have the agent read the page and propose the decisions. |
| **Precedent Rovo agent** | Answers "what did we decide about X, and why?", checks work for contradictions, lists recent decisions, and logs new ones after you confirm. |
| **`decision-check` Rovo skill** | The conflict check packaged as a skill any Rovo agent can use. |
| **MCP server (`rovo:mcp`)** | The same tools for Rovo Studio agents and external MCP clients. |
| **Admin page** | *Precedent settings* in Jira admin: decision count and a reset to sample data. |

All surfaces share one set of actions (`find-decisions`, `check-conflict`, `log-decision`, `list-recent-decisions`, `read-page`) and one decision log in **Forge SQL**. The app is installed once on Jira with Confluence connected, so both products see the same log.

## How the check works

`src/matching.js` is plain, unit-tested JavaScript, with no LLM call in the conflict check:

1. **Relevance:** decisions are scored on explicit links to the work item or its parent/links (strongest), tag matches (including multi-word phrases), and overlap of meaningful words. Generic words such as "data", "service" and "events" are ignored, and the project only breaks ties.
2. **Conflict:** each relevant decision is scanned for what it rejects ("not X", "instead of X", "X is ruled out", "excluding X") and what it adopts. If the work proposes something a decision rejected, it is a **possible conflict**; a weaker overlap is **review**; otherwise **consistent**.
3. **Unlogged decisions:** a persisted Teamwork Graph query finds Confluence pages that link to the work item. Precedent extracts decision statements from those pages (lines under a "Decisions" heading or with decision cues) and compares them with what is already logged.

The Rovo agent explains and acts on these results; it never invents decisions or ids. Every reference comes from the action output.

## Privacy and cost

- No personal data is stored: no account ids, no user names. See [PRIVACY.md](PRIVACY.md).
- Runs entirely on Atlassian (Forge functions, Forge SQL). No external egress and no Forge LLM usage.

## Try it (judges)

1. Use a site with Rovo, for example a Forge demo site.
2. Install Precedent with the installation link from the Devpost submission. Install on **Jira** and allow **Confluence** when asked.
3. Open any work item, find the **Precedent** panel and click **Load sample decisions** (or use *Jira settings → Apps → Precedent settings → Reset to sample data*).
4. Create a work item called *"Switch the partner API to GraphQL"*. The panel flags the sample decision *REST for public APIs, no GraphQL* as a possible conflict.
5. Click **Ask Precedent** to discuss it with the agent, or ask Rovo *"Does this work item contradict anything we already decided?"*.
6. In Confluence, write a meeting page with a **Decisions** heading and a Jira smart link to the ticket. Use **⋯ → Apps → Log a decision (Precedent)**. After Teamwork Graph syncs (a few minutes), the Jira panel shows the page under *From linked Confluence pages*.
7. MCP (optional): enable Precedent's tools under *Atlassian Administration → Apps → Connected apps → Precedent*, then add it as a tool in a Rovo Studio agent.

## Develop

```bash
npm install
npm test                     # matching logic unit tests
forge register               # first time only: sets app.id in manifest.yml
forge deploy
forge install                # Jira; then: forge install --product confluence
```

The Teamwork Graph query is registered once per app with `POST /gateway/api/twg/cypher-queries`; its key is in `src/twg.js`.

## Structure

| Path | What it is |
| --- | --- |
| `manifest.yml` | Issue panel, admin page, Confluence content action, Rovo agent, skill, MCP server, actions, SQL, migration trigger |
| `src/index.js` | Shared core, Rovo/MCP action handlers and UI resolvers |
| `src/matching.js` | Relevance scoring, conflict heuristics, decision extraction (pure, unit-tested) |
| `src/db.js` | Forge SQL schema, migrations and queries |
| `src/twg.js` | Teamwork Graph: Confluence pages linking to a work item |
| `src/context.js` | Loads Jira work item and Confluence page context as the user |
| `src/frontend/*.jsx` | UI Kit: Jira panel, Confluence dialog, admin page |
| `skills/decision-check/SKILL.md` | Reusable Rovo skill |
| `static/prompts/agent-prompt.txt` | Rovo agent instructions |
| `test/` | Node test runner tests |

## License

[MIT](LICENSE)
