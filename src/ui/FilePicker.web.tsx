import React, { useRef } from 'react';
import { Button } from './primitives';
export function FilePicker({
  onRead,
  onError,
}: {
  onRead: (text: string) => void;
  onError: (message: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept=".csv,text/csv"
        aria-label="Import CSV file"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          if (file.size > 2_000_000) {
            onError('Choose a CSV file under 2 MB.');
            return;
          }
          try {
            onRead(await file.text());
          } catch {
            onError('Could not read this file.');
          }
          e.target.value = '';
        }}
      />
      <Button variant="secondary" onPress={() => ref.current?.click()}>
        Choose CSV file
      </Button>
    </>
  );
}
