import { createContext, useContext, useState, type ReactNode } from 'react';

interface AppContextValue {
  lastUploadedSelfie: string | null;
  setLastUploadedSelfie: (data: string | null) => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export function AppProvider({ children }: { children: ReactNode }) {
  const [lastUploadedSelfie, setLastUploadedSelfie] = useState<string | null>(null);

  const value: AppContextValue = {
    lastUploadedSelfie,
    setLastUploadedSelfie,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
