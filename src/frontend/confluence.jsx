import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Form,
  FormFooter,
  FormSection,
  Label,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  TextArea,
  Textfield,
  useForm,
} from '@forge/react';
import { invoke, rovo, view } from '@forge/bridge';

// "Log a decision (Precedent)" in the Confluence page "..." menu.
const App = () => {
  const [draft, setDraft] = useState(null);
  const [saved, setSaved] = useState(null);
  const [saving, setSaving] = useState(false);
  const [handedOff, setHandedOff] = useState(false);
  const [rovoOn, setRovoOn] = useState(null);
  const { handleSubmit, register, getFieldId } = useForm();

  useEffect(() => {
    invoke('getPageDraft').then(setDraft);
    rovo
      .isEnabled()
      .then((on) => setRovoOn(Boolean(on)))
      .catch(() => setRovoOn(false));
  }, []);

  if (!draft) return <Spinner label="Reading this page" />;

  // UI Kit content-action dialogs can't close themselves (a known Forge limitation),
  // so after handing over to Rovo we say so instead of leaving a stale form open.
  if (handedOff) {
    return (
      <SectionMessage appearance="information" title="Precedent is reading this page">
        <Text>Follow along in the Rovo chat. Precedent will list the decisions it finds and ask before logging them.</Text>
        <Text>You can close this dialog.</Text>
      </SectionMessage>
    );
  }

  if (saved) {
    return (
      <Stack space="space.200">
        <SectionMessage appearance="success" title={`Logged ${saved.ref}`}>
          <Text>{saved.title}</Text>
          <Text>It now shows up on linked Jira work items and in the Precedent agent.</Text>
        </SectionMessage>
        <Button appearance="primary" onClick={() => view.close()}>
          Done
        </Button>
      </Stack>
    );
  }

  const submit = async (data) => {
    setSaving(true);
    const result = await invoke('logDecision', { ...data, sourceUrl: draft.url });
    setSaving(false);
    setSaved(result);
  };

  return (
    <Form onSubmit={handleSubmit(submit)}>
      <FormSection>
        <Text>Record a decision made on "{draft.title}". It will link back to this page.</Text>
        <Label labelFor={getFieldId('title')}>Decision title</Label>
        <Textfield {...register('title', { required: true })} placeholder="Billing stays on Postgres" />
        <Label labelFor={getFieldId('statement')}>What was decided</Label>
        <TextArea {...register('statement', { required: true })} />
        <Label labelFor={getFieldId('rationale')}>Why</Label>
        <TextArea {...register('rationale')} />
        <Label labelFor={getFieldId('tags')}>Keywords (comma-separated)</Label>
        <Textfield {...register('tags')} placeholder="postgres, billing" />
        <Label labelFor={getFieldId('issueKeys')}>Jira work items it applies to</Label>
        <Textfield {...register('issueKeys')} defaultValue={draft.issueKeys} placeholder="BILL-42, BILL-43" />
      </FormSection>
      {rovoOn === false && (
        <Text size="small">Rovo isn't turned on for this site, so Precedent can't read the page for you. Fill in the form instead.</Text>
      )}
      <FormFooter>
        {rovoOn !== false && (
        <Button
          appearance="subtle"
          onClick={() => {
            Promise.resolve()
              .then(() =>
                rovo.open({
                  type: 'forge',
                  agentKey: 'precedent-agent',
                  agentName: 'Precedent',
                  prompt: 'Find the decisions on this page and help me log them.',
                })
              )
              .then(() => setHandedOff(true))
              .catch(() => setRovoOn(false));
          }}
        >
          Let Precedent find them
        </Button>
        )}
        <Button appearance="primary" type="submit" isLoading={saving}>
          Log decision
        </Button>
      </FormFooter>
    </Form>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
