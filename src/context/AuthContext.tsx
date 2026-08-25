import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

// VITE_API_BASE must be set at deploy time (Vite env vars are baked in at
// build time, not read at runtime) — falls back to localhost for local dev.
const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:5500';
const STORAGE_KEY = 'vtr_auth';

export type CreditPlanId = 'plan_50' | 'plan_100';

export const CREDIT_PLANS: { id: CreditPlanId; priceRupees: number; items: number }[] = [
  { id: 'plan_50', priceRupees: 50, items: 4 },
  { id: 'plan_100', priceRupees: 100, items: 10 },
];

interface StoredAuth {
  token: string;
  phone: string;
}

// A plain (non-hook) accessor so fetch-based helpers like requestFashnTryOn()
// in src/ai/realTryOn.ts can attach the auth header without needing to be
// React components themselves.
export function getAuthToken(): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return (JSON.parse(raw) as StoredAuth).token ?? null;
  } catch {
    return null;
  }
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

let razorpayScriptPromise: Promise<void> | null = null;
function loadRazorpayScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Could not load the payment widget. Check your connection and try again.'));
      document.body.appendChild(script);
    });
  }
  return razorpayScriptPromise;
}

interface AuthContextValue {
  phone: string | null;
  isAuthenticated: boolean;
  creditsRemaining: number;
  setCreditsRemaining: (n: number) => void;

  sendOtp: (phone: string) => Promise<void>;
  verifyOtp: (phone: string, code: string) => Promise<void>;
  logout: () => void;
  refreshCredits: () => Promise<void>;

  purchasing: boolean;
  purchasePlan: (plan: CreditPlanId) => Promise<void>;

  loginModalOpen: boolean;
  openLoginModal: () => void;
  closeLoginModal: () => void;

  buyCreditsModalOpen: boolean;
  openBuyCreditsModal: () => void;
  closeBuyCreditsModal: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function apiFetch(path: string, options: RequestInit = {}, token?: string | null) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'Something went wrong. Please try again.');
  return json;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [phone, setPhone] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [creditsRemaining, setCreditsRemaining] = useState(0);
  const [purchasing, setPurchasing] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [buyCreditsModalOpen, setBuyCreditsModalOpen] = useState(false);

  // Restore a prior session on load, and confirm the token is still valid
  // (not expired/revoked) while picking up the latest credit balance —
  // avoids trusting a stale localStorage count after e.g. a purchase made
  // on another device.
  useEffect(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    try {
      const stored = JSON.parse(raw) as StoredAuth;
      setPhone(stored.phone);
      setToken(stored.token);
      apiFetch('/api/auth/me', {}, stored.token)
        .then((json) => setCreditsRemaining(json.creditsRemaining))
        .catch(() => {
          localStorage.removeItem(STORAGE_KEY);
          setPhone(null);
          setToken(null);
        });
    } catch {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  const sendOtp = async (phoneNumber: string) => {
    await apiFetch('/api/auth/otp/send', { method: 'POST', body: JSON.stringify({ phone: phoneNumber }) });
  };

  const verifyOtp = async (phoneNumber: string, code: string) => {
    const json = await apiFetch('/api/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ phone: phoneNumber, code }),
    });
    setPhone(json.phone);
    setToken(json.token);
    setCreditsRemaining(json.creditsRemaining);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: json.token, phone: json.phone }));
    setLoginModalOpen(false);
  };

  const logout = () => {
    localStorage.removeItem(STORAGE_KEY);
    setPhone(null);
    setToken(null);
    setCreditsRemaining(0);
  };

  const refreshCredits = async () => {
    if (!token) return;
    try {
      const json = await apiFetch('/api/auth/me', {}, token);
      setCreditsRemaining(json.creditsRemaining);
    } catch {
      // token may have expired between requests — leave state as-is, the
      // next gated action will surface a 401 and prompt login again.
    }
  };

  const purchasePlan = async (plan: CreditPlanId) => {
    if (!token) throw new Error('Please log in first.');
    setPurchasing(true);
    try {
      await loadRazorpayScript();
      const order = await apiFetch('/api/credits/purchase/order', { method: 'POST', body: JSON.stringify({ plan }) }, token);

      await new Promise<void>((resolve, reject) => {
        const razorpay = new window.Razorpay!({
          key: order.keyId,
          order_id: order.orderId,
          amount: order.amount,
          currency: order.currency,
          name: 'Virtual Trial Room',
          description: 'Trial Room try-on credits',
          prefill: phone ? { contact: phone } : undefined,
          theme: { color: '#4f46e5' },
          handler: async (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
            try {
              const verified = await apiFetch('/api/credits/purchase/verify', { method: 'POST', body: JSON.stringify(response) }, token);
              setCreditsRemaining(verified.creditsRemaining);
              setBuyCreditsModalOpen(false);
              resolve();
            } catch (err) {
              reject(err);
            }
          },
          modal: { ondismiss: () => reject(new Error('Payment cancelled.')) },
        });
        razorpay.open();
      });
    } finally {
      setPurchasing(false);
    }
  };

  const value: AuthContextValue = {
    phone,
    isAuthenticated: Boolean(token),
    creditsRemaining,
    setCreditsRemaining,
    sendOtp,
    verifyOtp,
    logout,
    refreshCredits,
    purchasing,
    purchasePlan,
    loginModalOpen,
    openLoginModal: () => setLoginModalOpen(true),
    closeLoginModal: () => setLoginModalOpen(false),
    buyCreditsModalOpen,
    openBuyCreditsModal: () => setBuyCreditsModalOpen(true),
    closeBuyCreditsModal: () => setBuyCreditsModalOpen(false),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
