import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { AuthProvider } from './context/AuthContext';
import NavBar from './components/NavBar';
import LoginModal from './components/LoginModal';
import BuyCreditsModal from './components/BuyCreditsModal';

import TrialRoomPage from './pages/TrialRoom';
import ColorAdvisorPage from './pages/ColorAdvisor';
import FashionAssistantPage from './pages/FashionAssistant';
import TrendsPage from './pages/Trends';
import SizePredictorPage from './pages/SizePredictor';
import DisplayPage from './pages/Display';

// The showroom TV (/display) is a customer-facing screen with no navigation
// of its own — it must not render inside the app's sidebar/nav shell.
function AppShell() {
  const location = useLocation();
  if (location.pathname === '/display') return <DisplayPage />;

  return (
    <div className="min-h-screen bg-slate-50 md:flex">
      <NavBar />
      <LoginModal />
      <BuyCreditsModal />
      <main className="flex-1 min-w-0">
        <Routes>
          <Route path="/" element={<Navigate to="/trial-room" replace />} />
          <Route path="/trial-room" element={<TrialRoomPage />} />
          <Route path="/color-advisor" element={<ColorAdvisorPage />} />
          <Route path="/assistant" element={<FashionAssistantPage />} />
          <Route path="/trends" element={<TrendsPage />} />
          <Route path="/size-predictor" element={<SizePredictorPage />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppProvider>
        <BrowserRouter>
          <AppShell />
        </BrowserRouter>
      </AppProvider>
    </AuthProvider>
  );
}
