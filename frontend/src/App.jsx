import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import Navbar from './components/Navbar';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';
import Register from './pages/Register';
import Onboarding from './pages/Onboarding';
import Dashboard from './pages/Dashboard';
import Savings from './pages/Savings';
import Investments from './pages/Investments';
import Comparison from './pages/Comparison';
import Profile from './pages/Profile';

const App = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-slate-50">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="mt-4 text-sm text-gray-500">Loading Fingate...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {user && user.onboardingComplete && <Navbar />}

      <Routes>
        {/* public */}
        <Route
          path="/login"
          element={user ? <Navigate to={user.onboardingComplete ? '/dashboard' : '/onboarding'} replace /> : <Login />}
        />
        <Route
          path="/register"
          element={user ? <Navigate to={user.onboardingComplete ? '/dashboard' : '/onboarding'} replace /> : <Register />}
        />

        {/* onboarding, only when logged in but not done yet */}
        <Route
          path="/onboarding"
          element={
            !user ? <Navigate to="/login" replace /> :
            user.onboardingComplete ? <Navigate to="/dashboard" replace /> :
            <Onboarding />
          }
        />

        {/* main app, only when logged in + onboarded */}
        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/savings" element={<Savings />} />
          <Route path="/investments" element={<Investments />} />
          <Route path="/comparison" element={<Comparison />} />
          <Route path="/profile" element={<Profile />} />
        </Route>

        {/* fallback redirect */}
        <Route path="*" element={<Navigate to={user ? (user.onboardingComplete ? '/dashboard' : '/onboarding') : '/login'} replace />} />
      </Routes>
    </div>
  );
};

export default App;
