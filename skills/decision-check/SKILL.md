---
name: decision-check
description: Check whether a Jira work item, pull request or proposed change contradicts a decision the team already made, and explain the evidence. Use whenever someone plans, reviews or starts work that could touch an earlier architectural, product or process decision.
allowed-tools: find-decisions check-conflict
---

# Decision check

Use this skill before work starts, during review, or whenever someone asks "is this OK given what we decided?".

## Steps

1. Identify the work. Prefer a Jira work item key (from the current page or the user's message). If there is none, use the user's description of the change as the proposal text.
2. Call `check-conflict` with `issueKey` or `proposal`.
3. If the result has no related decisions, call `find-decisions` with a short topic query (2-4 key nouns from the work) to make sure nothing was missed.
4. Report in this order:
   - One verdict line: **Possible conflict**, **Needs review** or **Consistent with past decisions**.
   - One bullet per flagged decision: `D-<id> <title>` (date, and owner if one is named), the decision statement in quotes, and one sentence on how the work goes against it.
   - Related decisions that are consistent, as a single short list.
   - If the result has `notLoggedYet`: a "Not logged yet (from linked Confluence pages)" section with each page and its decision statements. These were found through Teamwork Graph and still count as decisions.
5. End with one recommended next step:
   - change the work to fit the decision, or
   - ask the team (or the decision owner, if one is named) whether it still holds, or
   - log a new decision that supersedes the old one (the agent's `log-decision` action, after the user confirms).

## Judgement notes

- The action's verdict is heuristic. Read the decision statement and rationale yourself; downgrade a "possible conflict" to "review" if the work only mentions the technology without adopting it.
- A decision marked superseded never counts as a conflict.
- Never invent decisions, ids, owners or dates.
