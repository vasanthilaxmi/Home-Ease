import React, { useContext } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Login from './components/Login';
import CustomerDashboard from './components/CustomerDashboard';
import WorkerDashboard from './components/WorkerDashboard';
import ProfileModal from './components/ProfileModal';
import { AuthProvider, AuthContext } from './AuthContext';
import './App.css'; 

const AppRoutes = () => {
  const { isAuthenticated, userRole, isProfileComplete, updateProfileCompleteStatus } = useContext(AuthContext);

  return (
    <Router>
      {/* If authenticated but profile is incomplete, force the profile modal to appear */}
      {isAuthenticated && !isProfileComplete && (
        <ProfileModal onComplete={updateProfileCompleteStatus} />
      )}

      <Routes>
        <Route 
          path="/login" 
          element={isAuthenticated ? <Navigate to={userRole === 'worker' ? "/worker" : "/customer"} /> : <Login />} 
        />
        <Route 
          path="/customer/*" 
          element={isAuthenticated && userRole === 'customer' ? <CustomerDashboard /> : <Navigate to="/login" />} 
        />
        <Route 
          path="/worker/*" 
          element={isAuthenticated && userRole === 'worker' ? <WorkerDashboard /> : <Navigate to="/login" />} 
        />
        <Route path="*" element={<Navigate to="/login" />} />
      </Routes>
    </Router>
  );
};

function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}

export default App;