import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Form,
  FormFooter,
  FormSection,
  Heading,
  Inline,
  Label,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  TextArea,
  Textfield,
  useForm,
} from '@forge/react';
import { invoke, rovo } from '@forge/bridge';

const VERDICT = {
  'possible-conflict': { appearance: 'removed', label: 'Possible conflict' },
  review: { appearance: 'moved', label: 'Review' },
  clear: { appearance: 'success', label: 'Consistent' },
};

function DecisionCard({ d }) {
  const v = VERDICT[d.verdict] || VERDICT.clear;
  return (
    <Box padding="space.150" xcss={{ borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid', borderRadius: 'border.radius' }}>
      <Stack space="space.075">
        <Inline>
          <Lozenge appearance={v.appearance} maxWidth={200}>
            {v.label}
          </Lozenge>
        </Inline>
        <Text weight="bold">
          {d.ref}: {d.title}
        </Text>
        <Text>{d.statement}</Text>
        {d.verdict !== 'clear' && <Text size="small">{d.evidence}</Text>}
        <Text size="small" color="color.text.subtlest">
          {[d.owner, d.decidedAt, d.reasons?.join(' · ')].filter(Boolean).join(' · ')}
        </Text>
        {d.sourceUrl && (
          <Link href={d.sourceUrl} openNewTab>
            Where it was decided
          </Link>
        )}
      </Stack>
    </Box>
  );
}

function LogDecisionForm({ onSaved, onCancel }) {
  const { handleSubmit, register, getFieldId, formState } = useForm();
  const [saving, setSaving] = useState(false);
  const submit = async (data) => {
    setSaving(true);
    const saved = await invoke('logDecision', data);
    setSaving(false);
    onSaved(saved);
  };
  return (
    <Form onSubmit={handleSubmit(submit)}>
      <FormSection>
        <Label labelFor={getFieldId('title')}>Decision title</Label>
        <Textfield {...register('title', { required: true })} placeholder="Billing stays on Postgres" />
        <Label labelFor={getFieldId('statement')}>What was decided</Label>
        <TextArea {...register('statement', { required: true })} />
        <Label labelFor={getFieldId('rationale')}>Why</Label>
        <TextArea {...register('rationale')} />
        <Label labelFor={getFieldId('tags')}>Keywords (comma-separated)</Label>
        <Textfield {...register('tags')} placeholder="postgres, billing" />
        <Label labelFor={getFieldId('sourceUrl')}>Link to where it was decided</Label>
        <Textfield {...register('sourceUrl')} />
      </FormSection>
      <FormFooter>
        <Button appearance="subtle" onClick={onCancel}>
          Cancel
        </Button>
        <Button appearance="primary" type="submit" isLoading={saving} isDisabled={formState?.isSubmitting}>
          Log decision
        </Button>
      </FormFooter>
    </Form>
  );
}

const App = () => {
  const [data, setData] = useState(null);
  const [mode, setMode] = useState('view');
  const [notice, setNotice] = useState(null);
  // null = still checking; false = this site has no Rovo, so hide the agent buttons.
  const [rovoOn, setRovoOn] = useState(null);

  const load = async () => {
    setData(null);
    setData(await invoke('getPanelData'));
  };
  useEffect(() => {
    load();
    rovo
      .isEnabled()
      .then((on) => setRovoOn(Boolean(on)))
      .catch(() => setRovoOn(false));
  }, []);

  // rovo.open throws when chat can't open (for example, Rovo isn't active on the site).
  // Then we hide the agent buttons and explain, instead of a button that does nothing.
  const openAgent = (prompt) =>
    Promise.resolve()
      .then(() => rovo.open({ type: 'forge', agentKey: 'precedent-agent', agentName: 'Precedent', prompt }))
      .catch(() => setRovoOn(false));

  const askAgent = () =>
    openAgent(`Does ${data?.work?.key || 'this work item'} contradict anything we already decided? Explain with the decision ids.`);

  if (!data) return <Spinner label="Checking decisions" />;
  if (data.error) {
    return (
      <SectionMessage appearance="error" title="Precedent couldn't check this work item">
        <Text>{data.error}</Text>
        <Button onClick={load}>Try again</Button>
      </SectionMessage>
    );
  }

  if (mode === 'log') {
    return (
      <LogDecisionForm
        onCancel={() => setMode('view')}
        onSaved={(s) => {
          setNotice(`Logged ${s.ref}: ${s.title}`);
          setMode('view');
          load();
        }}
      />
    );
  }

  const flagged = data.results.filter((r) => r.verdict !== 'clear');
  const clear = data.results.filter((r) => r.verdict === 'clear');

  return (
    <Stack space="space.200">
      {notice && <SectionMessage appearance="success">{notice}</SectionMessage>}

      {data.total === 0 ? (
        <SectionMessage appearance="information" title="No decisions logged yet">
          <Text>Log your team's first decision, or load the sample decisions to see how Precedent works.</Text>
          <Inline space="space.100">
            <Button
              onClick={async () => {
                const r = await invoke('loadSampleData');
                setNotice(`Loaded ${r.loaded} sample decisions`);
                load();
              }}
            >
              Load sample decisions
            </Button>
          </Inline>
        </SectionMessage>
      ) : flagged.length ? (
        <SectionMessage appearance="warning" title={`${flagged.length} decision${flagged.length > 1 ? 's' : ''} to check`}>
          <Text>This work may go against what the team already decided.</Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance="success" title="No conflicts found">
          <Text>
            {data.results.length
              ? `${data.results.length} related decision${data.results.length > 1 ? 's' : ''}, all consistent with this work.`
              : 'No logged decisions relate to this work item.'}
          </Text>
        </SectionMessage>
      )}

      {flagged.map((d) => (
        <DecisionCard key={d.id} d={d} />
      ))}
      {clear.length > 0 && (
        <Stack space="space.050">
          <Heading size="xsmall">Consistent with this work</Heading>
          {clear.map((d) => (
            <Inline key={d.id} space="space.100" alignBlock="center">
              <Lozenge appearance="success">{d.ref}</Lozenge>
              {d.sourceUrl ? (
                <Link href={d.sourceUrl} openNewTab>
                  {d.title}
                </Link>
              ) : (
                <Text>{d.title}</Text>
              )}
            </Inline>
          ))}
        </Stack>
      )}

      {data.total > 0 && (
        <Text size="small" color="color.text.subtlest">
          {data.total} decision{data.total === 1 ? '' : 's'} in your team's log
        </Text>
      )}
      {(data.linkedPages || []).length > 0 && (
        <Stack space="space.100">
          <Heading size="xsmall">From linked Confluence pages</Heading>
          <Text size="small" color="color.text.subtlest">
            Found through Teamwork Graph: pages that link to this work item.
          </Text>
          {data.linkedPages.map((p) => (
            <Box
              key={p.id}
              padding="space.150"
              xcss={{ borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid', borderRadius: 'border.radius' }}
            >
              <Stack space="space.075">
                <Link href={p.url} openNewTab>
                  {p.title}
                </Link>
                {p.unlogged > 0 ? (
                  <Inline space="space.100" alignBlock="center">
                    <Lozenge appearance="new">{`${p.unlogged} not logged yet`}</Lozenge>
                    {rovoOn !== false && (
                    <Button
                      appearance="subtle"
                      onClick={() =>
                        openAgent(
                          `Read the Confluence page "${p.title}" (page id ${p.id}), list the decisions on it that are not in the Precedent log yet, and help me log them.`
                        )
                      }
                    >
                      Log with Precedent
                    </Button>
                    )}
                  </Inline>
                ) : (
                  <Text size="small">
                    {p.decisionStatements.length
                      ? `All decisions logged (${p.loggedRefs.join(', ')})`
                      : 'No decisions found on this page'}
                  </Text>
                )}
              </Stack>
            </Box>
          ))}
        </Stack>
      )}

      <Inline space="space.100">
        <Button appearance="primary" onClick={() => setMode('log')}>
          Log a decision
        </Button>
        {rovoOn !== false && <Button onClick={askAgent}>Ask Precedent</Button>}
        <Button appearance="subtle" onClick={load}>
          Re-check
        </Button>
      </Inline>
      {rovoOn === false && (
        <Text size="small" color="color.text.subtlest">
          Rovo isn't turned on for this site, so the Precedent chat agent is unavailable. Everything in this panel still works.
        </Text>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
