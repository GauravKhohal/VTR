import { useState } from 'react';
import { useAuth } from '../context/AuthContext';

type Step = 'phone' | 'code';

export default function LoginModal() {
  const { loginModalOpen, closeLoginModal, sendOtp, verifyOtp } = useAuth();
  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState('+91');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loginModalOpen) return null;

  const reset = () => {
    setStep('phone');
    setPhone('+91');
    setCode('');
    setError(null);
  };

  const handleClose = () => {
    reset();
    closeLoginModal();
  };

  const handleSendOtp = async () => {
    setError(null);
    setLoading(true);
    try {
      await sendOtp(phone);
      setStep('code');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    setError(null);
    setLoading(true);
    try {
      await verifyOtp(phone, code);
      reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between">
          <h2 className="text-lg font-bold text-slate-900">Log in to try items</h2>
          <button onClick={handleClose} aria-label="Close" className="text-slate-400 hover:text-slate-700">
            ✕
          </button>
        </div>
        <p className="text-sm text-slate-500 mt-1">
          {step === 'phone' ? "We'll text you a one-time code." : `Enter the code sent to ${phone}.`}
        </p>

        <div className="mt-5 space-y-3">
          {step === 'phone' ? (
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+919876543210"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
            />
          ) : (
            <input
              type="text"
              inputMode="numeric"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="123456"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
            />
          )}

          {error && <p className="text-xs text-rose-600">{error}</p>}

          <button
            onClick={step === 'phone' ? handleSendOtp : handleVerify}
            disabled={loading || (step === 'phone' ? phone.trim().length < 8 : code.trim().length === 0)}
            className="w-full px-5 py-2.5 rounded-full bg-indigo-600 text-white font-medium disabled:opacity-40 disabled:cursor-not-allowed hover:bg-indigo-700"
          >
            {loading ? 'Please wait...' : step === 'phone' ? 'Send Code' : 'Verify & Log In'}
          </button>

          {step === 'code' && (
            <button onClick={() => setStep('phone')} className="w-full text-xs text-slate-500 hover:text-slate-700">
              Use a different number
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
