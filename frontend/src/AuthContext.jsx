import React, { createContext, useState } from 'react';

export const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [userRole, setUserRole] = useState(localStorage.getItem('role') || 'customer');
  const [isAuthenticated, setIsAuthenticated] = useState(!!localStorage.getItem('token'));
  const [isProfileComplete, setIsProfileComplete] = useState(localStorage.getItem('isProfileComplete') !== 'false');

  const login = (token, role, profileComplete) => {
    localStorage.setItem('token', token);
    localStorage.setItem('role', role);
    localStorage.setItem('isProfileComplete', profileComplete);
    setIsAuthenticated(true);
    setUserRole(role);
    setIsProfileComplete(profileComplete);
  };

  const updateProfileCompleteStatus = (newRole) => {
    localStorage.setItem('isProfileComplete', 'true');
    localStorage.setItem('role', newRole);
    setIsProfileComplete(true);
    setUserRole(newRole);
  };

  const logout = () => {
    localStorage.clear();
    setIsAuthenticated(false);
    setUserRole(null);
    setIsProfileComplete(true);
  };

  return (
    <AuthContext.Provider value={{ isAuthenticated, userRole, isProfileComplete, login, updateProfileCompleteStatus, logout }}>
      {children}
    </AuthContext.Provider>
  );
};