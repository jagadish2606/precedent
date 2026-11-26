# Precedent privacy policy

_Last updated: 26 November 2026_

Precedent is a Forge app for Jira, Confluence and Rovo, made by Jagadish Kamalakannan.

## What Precedent stores

Precedent keeps a decision log in Forge SQL storage inside your Atlassian site's Forge environment. Each decision holds:

- the title, statement, rationale and tags that a user enters or confirms,
- the related Jira work item keys and project key,
- a link to the Confluence page the decision came from,
- dates and a status (active or superseded).

Precedent does **not** store personal data. It does not save Atlassian account ids, user names, email addresses or any other information about users. The bundled sample decisions use fictional names.

## What Precedent reads

To check work against decisions, Precedent reads, as the current user and only when asked:

- the Jira work item being viewed (summary, description, labels, parent and links),
- the Confluence page being viewed,
- Teamwork Graph links between Confluence pages and Jira work items.

This content is used to answer the request and is not stored, except for decisions that a user explicitly confirms and logs.

## Where data goes

Precedent runs entirely on Atlassian's Forge platform. It makes no calls to services outside Atlassian, uses no analytics and shares no data with third parties.

## Removing data

A Jira admin can clear the decision log at any time from **Jira settings → Apps → Precedent settings**. Uninstalling the app removes its Forge storage according to Atlassian's Forge data retention rules.

## Contact

Questions: jagadishkamil.141@gmail.com
