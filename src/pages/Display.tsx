import { useEffect, useState } from 'react';

// VITE_API_BASE must be set at deploy time (Vite env vars are baked in at
// build time, not read at runtime) — falls back to localhost for local dev.
const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:5500';
const STORAGE_KEY = 'vtr-display-code';

function randomCode(): string {
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

// Showroom TV page: shows a pairing code until a tablet's Trial Room pushes a
// try-on result to that same code, then goes fullscreen with the result until
// the tablet resets it (new customer) or pushes another one.
export default function DisplayPage() {
  const [code, setCode] = useState<string>(() => {
    const existing = localStorage.getItem(STORAGE_KEY);
    if (existing) return existing;
    const fresh = randomCode();
    localStorage.setItem(STORAGE_KEY, fresh);
    return fresh;
  });
  const [resultPath, setResultPath] = useState<string | null>(null);

  useEffect(() => {
    setResultPath(null);
    const source = new EventSource(`${API_BASE}/api/display/${code}/stream`);
    source.addEventListener('result', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { resultPath: string };
      setResultPath(data.resultPath);
    });
    source.addEventListener('reset', () => setResultPath(null));
    return () => source.close();
  }, [code]);

  const rePair = () => {
    const fresh = randomCode();
    localStorage.setItem(STORAGE_KEY, fresh);
    setCode(fresh);
  };

  if (resultPath) {
    return (
      <div className="fixed inset-0 bg-black flex items-center justify-center">
        <img
          key={resultPath}
          src={`${API_BASE}${resultPath}`}
          alt="Try-on result"
          className="max-w-full max-h-full object-contain"
        />
        <p className="absolute bottom-4 right-6 text-xs text-white/40 font-mono">{code}</p>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-950 text-white flex flex-col items-center justify-center gap-6 px-8 text-center">
      <p className="text-2xl md:text-4xl font-bold tracking-tight">✨ VirtualTrail</p>
      <p className="text-base md:text-lg text-slate-300 max-w-md">
        Enter this code in the Trial Room on the tablet to show try-on results here.
      </p>
      <p className="text-6xl md:text-8xl font-mono font-black tracking-[0.2em] text-indigo-300">{code}</p>
      <button onClick={rePair} className="mt-8 text-xs text-slate-500 hover:text-slate-300 underline">
        Change pairing code
      </button>
    </div>
  );
}
