import { useState } from 'react';
import { useAuth, CREDIT_PLANS, type CreditPlanId } from '../context/AuthContext';

export default function BuyCreditsModal() {
  const { buyCreditsModalOpen, closeBuyCreditsModal, purchasing, purchasePlan, creditsRemaining } = useAuth();
  const [error, setError] = useState<string | null>(null);

  if (!buyCreditsModalOpen) return null;

  const handleBuy = async (plan: CreditPlanId) => {
    setError(null);
    try {
      await purchasePlan(plan);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment failed. Please try again.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between">
          <h2 className="text-lg font-bold text-slate-900">Buy try-on credits</h2>
          <button onClick={closeBuyCreditsModal} aria-label="Close" className="text-slate-400 hover:text-slate-700">
            ✕
          </button>
        </div>
        <p className="text-sm text-slate-500 mt-1">
          You have {creditsRemaining} credit{creditsRemaining === 1 ? '' : 's'} left. Each AI try-on (a shirt, pant, blazer, etc.) uses 1 credit.
        </p>

        <div className="grid gap-3 mt-5">
          {CREDIT_PLANS.map((plan) => (
            <button
              key={plan.id}
              onClick={() => handleBuy(plan.id)}
              disabled={purchasing}
              className="p-4 rounded-2xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50 text-left flex items-center justify-between transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <div>
                <div className="font-semibold text-slate-800">{plan.items} item try-ons</div>
                <div className="text-xs text-slate-500">₹{(plan.priceRupees / plan.items).toFixed(1)} per item</div>
              </div>
              <div className="text-xl font-bold text-indigo-700">₹{plan.priceRupees}</div>
            </button>
          ))}
        </div>

        {error && <p className="text-xs text-rose-600 mt-3">{error}</p>}
        {purchasing && <p className="text-xs text-slate-500 mt-3">Waiting for payment...</p>}
      </div>
    </div>
  );
}
