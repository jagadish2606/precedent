// Demo decisions for judges and the video. Loaded with one click from the issue panel
// ("Load sample decisions") when the decision log is empty.
export const SAMPLE_DECISIONS = [
  {
    title: 'REST for public APIs, no GraphQL',
    statement: 'Public partner APIs are REST with OpenAPI specs. We are not exposing GraphQL to partners.',
    rationale: 'Partners asked for simple, cacheable endpoints, and our gateway rate-limits per route.',
    tags: 'rest, graphql, api, partners',
    decidedAt: '2026-05-04',
    ownerName: 'Arjun (API guild)',
  },
  {
    title: 'Feature flags through LaunchControl only',
    statement: 'All feature flags go through LaunchControl. Avoid hard-coded environment flags.',
    rationale: 'Hard-coded flags caused the April rollback incident; LaunchControl gives audit and instant kill switches.',
    tags: 'feature flags, launchcontrol, rollout',
    decidedAt: '2026-04-21',
    ownerName: 'Meera (SRE)',
  },
  {
    title: 'Mobile app stays React Native',
    statement: 'The mobile app stays on React Native for 2026. Rather than Flutter, we invest in shared components.',
    rationale: 'Two web engineers maintain mobile part-time; one shared language keeps that possible.',
    tags: 'mobile, react native, flutter',
    decidedAt: '2026-01-30',
    ownerName: 'Karthik (Mobile)',
  },
  {
    title: 'Retain logs for 30 days',
    statement: 'Application logs are retained for 30 days, never longer, and must not contain card numbers.',
    rationale: 'PCI scope and storage cost; anything longer goes to the audit pipeline instead.',
    tags: 'logging, retention, pci, compliance',
    decidedAt: '2026-06-02',
    ownerName: 'Divya (Security)',
  },
  {
    title: 'Kafka for service-to-service events',
    statement: 'Service-to-service events go through Kafka. Stop using direct webhooks between internal services.',
    rationale: 'Webhooks between services caused retry storms; Kafka gives replay and ordering.',
    tags: 'kafka, events, webhooks, messaging',
    decidedAt: '2026-07-15',
    ownerName: 'Priya (Platform lead)',
  },
];
