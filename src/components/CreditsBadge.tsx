import { useAuth } from '../context/AuthContext';

export default function CreditsBadge() {
  const { isAuthenticated, creditsRemaining, openLoginModal, openBuyCreditsModal } = useAuth();

  return (
    <button
      onClick={isAuthenticated ? openBuyCreditsModal : openLoginModal}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100"
    >
      <span>✨</span>
      {isAuthenticated ? `${creditsRemaining} try-on${creditsRemaining === 1 ? '' : 's'} left` : 'Log in to try on'}
    </button>
  );
}
