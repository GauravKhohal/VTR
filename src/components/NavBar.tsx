import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import CreditsBadge from './CreditsBadge';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/trial-room', label: 'Trial Room', icon: '👕' },
  { to: '/color-advisor', label: 'Color Advisor', icon: '🎨' },
  { to: '/size-predictor', label: 'Size Predictor', icon: '📏' },
  { to: '/assistant', label: 'Ask AI', icon: '💬' },
  { to: '/trends', label: 'Trends', icon: '📈' },
];

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
    isActive ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
  }`;

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex flex-col h-full">
      <NavLink to="/trial-room" onClick={onNavigate} className="font-bold text-lg text-indigo-700 px-4 py-4 shrink-0">
        ✨ VirtualTrail
      </NavLink>

      <nav className="flex-1 overflow-y-auto px-3 pb-4 space-y-0.5">
        {NAV_ITEMS.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} onClick={onNavigate} className={linkClass}>
            <span className="text-base leading-none">{item.icon}</span>
            {item.label}
          </NavLink>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-200 shrink-0">
        <CreditsBadge />
      </div>
    </div>
  );
}

export default function NavBar() {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <>
      {/* Desktop: fixed-width left sidebar */}
      <aside className="hidden md:block w-60 shrink-0 sticky top-0 h-screen bg-white border-r border-slate-200">
        <SidebarContent />
      </aside>

      {/* Mobile: slim top bar + slide-in drawer */}
      <header className="md:hidden sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-slate-200 flex items-center justify-between px-4 py-3">
        <NavLink to="/trial-room" className="font-bold text-lg text-indigo-700">
          ✨ VirtualTrail
        </NavLink>
        <button
          onClick={() => setDrawerOpen(true)}
          aria-label="Open menu"
          className="p-2 rounded-lg border border-slate-300 text-slate-700"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <line x1="4" y1="6" x2="20" y2="6" />
            <line x1="4" y1="12" x2="20" y2="12" />
            <line x1="4" y1="18" x2="20" y2="18" />
          </svg>
        </button>
      </header>

      {drawerOpen && (
        <div className="md:hidden fixed inset-0 z-40">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setDrawerOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-64 bg-white shadow-xl">
            <button
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
              className="absolute top-4 right-3 p-1.5 text-slate-500 hover:text-slate-800"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <line x1="6" y1="6" x2="18" y2="18" />
                <line x1="18" y1="6" x2="6" y2="18" />
              </svg>
            </button>
            <SidebarContent onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}
    </>
  );
}
