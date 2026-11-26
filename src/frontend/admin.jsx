import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Heading, SectionMessage, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

// Jira admin page: Apps > Precedent settings.
const App = () => {
  const [total, setTotal] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  const refresh = () => invoke('getStats').then((s) => setTotal(s.total));
  useEffect(() => {
    refresh();
  }, []);

  const reset = async () => {
    setBusy(true);
    const r = await invoke('resetToSampleData');
    setBusy(false);
    setConfirming(false);
    setDone(r);
    refresh();
  };

  return (
    <Stack space="space.200">
      <Heading size="medium">Precedent settings</Heading>
      <Text>{total === null ? 'Counting decisions...' : `${total} decisions in the log.`}</Text>
      {done && (
        <SectionMessage appearance="success" title="Log reset">
          <Text>{`The log now holds ${done.total} sample decisions.`}</Text>
        </SectionMessage>
      )}
      <SectionMessage appearance="warning" title="Reset to sample data">
        <Text>
          Deletes every decision in the log and loads the sample decisions. Use it to prepare a demo or a test site. This
          can't be undone.
        </Text>
        {confirming ? (
          <Stack space="space.100">
            <Text weight="bold">Delete all {total} decisions and load the samples?</Text>
            <Button appearance="danger" isLoading={busy} onClick={reset}>
              Yes, reset the log
            </Button>
            <Button appearance="subtle" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </Stack>
        ) : (
          <Button onClick={() => setConfirming(true)}>Reset to sample data</Button>
        )}
      </SectionMessage>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
