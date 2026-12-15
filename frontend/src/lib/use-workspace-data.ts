"use client";

import { createContext, useContext, useEffect, useState } from "react";

export const GuestChanges = createContext(0);

export function useWorkspaceData<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [manualVersion, setRefreshVersion] = useState(0);
  // Background updates reload the data without unmounting filters or forms.
  const refreshVersion = manualVersion + useContext(GuestChanges);
  const [result, setResult] = useState<{ version: number; data?: T; error?: string }>();

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ version: manualVersion, data });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) {
          setResult((previous) => previous?.version === manualVersion && previous.data
            ? previous
            : { version: manualVersion, error: error.message });
        }
      });
    return () => controller.abort();
  }, [load, refreshVersion, manualVersion]);

  const loading = result?.version !== manualVersion;
  return {
    data: result?.data,
    error: loading ? undefined : result?.error,
    loading,
    refreshVersion,
    refresh: () => setRefreshVersion((version) => version + 1),
  };
}
