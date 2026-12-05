import React, { useState, useContext } from 'react';
import { AuthContext } from '../AuthContext';
import api from '../api';
import './Login.css';

// Import your exact image here
import logoImage from '../assets/Homeservice_logo_2.png'; 

function Login() {
  const { login } = useContext(AuthContext);
  const [showModal, setShowModal] = useState(false);
  const [step, setStep] = useState(1);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSendOtp = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post('/auth/send-otp', { phone });
      setStep(2);
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to send OTP");
    } finally {
      setLoading(false);
    }
  };

const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const response = await api.post('/auth/verify-otp', { phone, otp });
      const { access_token, is_profile_complete } = response.data;
      
      // Decode JWT to see existing role if any
      const payload = JSON.parse(atob(access_token.split('.')[1]));
      const userRole = payload.role || 'customer';

      // Pass everything to context
      login(access_token, userRole, is_profile_complete);
    } catch (err) {
      setError(err.response?.data?.detail || "Invalid OTP");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="landing-container">
      {/* Navbar */}
      <nav className="navbar">
        <div className="logo-container">
          <img src={logoImage} alt="Home Ease Logo" className="navbar-logo" />
        </div>
        <div className="nav-links">
          <a href="#" className="nav-link">ℹ About</a>
          <a href="#" className="nav-link">⚒ Services</a>
          <a href="#" className="nav-link">📞 Contact</a>
        </div>
      </nav>

      {/* Hero Section */}
      <main className="hero-section">
        
        {/* Main large image replacing the merged text */}
        <img src={logoImage} alt="Home Ease Main Logo" className="hero-main-logo" />
        
        <h2 className="hero-subtitle">Trusted Home Services</h2>
        <p className="hero-description">Book trusted professionals in minutes. Fast. Secure. Reliable.</p>

        <div className="button-group">
          <button className="btn-primary" onClick={() => setShowModal(true)}>
            Create Account ➔
          </button>
          <button className="btn-secondary" onClick={() => setShowModal(true)}>
            ➔ Login
          </button>
        </div>

        {/* Features Grid */}
        <div className="features-grid">
          <div className="feature-card">
            <div className="feature-icon">🧠</div>
            <h3>AI Assistance</h3>
            <p>Smart recommendations for faster bookings.</p>
          </div>
          <div className="feature-card">
            <div className="feature-icon">🛡️</div>
            <h3>Verified Workers</h3>
            <p>Trusted professionals for every service.</p>
          </div>
          <div className="feature-card">
            <div className="feature-icon">📍</div>
            <h3>Live Tracking</h3>
            <p>Track worker location in real time.</p>
          </div>
          <div className="feature-card">
            <div className="feature-icon">💳</div>
            <h3>Secure Payments</h3>
            <p>Fast and protected online transactions.</p>
          </div>
        </div>

        {/* Bottom Icons */}
        <div className="bottom-icons">
          <div className="bottom-icon">⚡</div>
          <div className="bottom-icon">🔧</div>
          <div className="bottom-icon">🧹</div>
          <div className="bottom-icon">🔨</div>
          <div className="bottom-icon">🚿</div>
        </div>
      </main>

      <footer className="footer-text">
        © 2026 Home Ease
      </footer>

      {/* Authentication Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <h2 style={{ marginBottom: "1rem" }}>{step === 1 ? "Welcome Back" : "Enter OTP"}</h2>
            {error && <p style={{ color: "#ff4444", fontSize: "0.9rem" }}>{error}</p>}
            
            {step === 1 ? (
              <form onSubmit={handleSendOtp}>
                <input 
                  type="text" 
                  className="modal-input" 
                  placeholder="Phone Number (e.g. 9876543210)" 
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                  pattern="\d{10}"
                  title="Please enter a valid 10-digit phone number"
                />
                <button type="submit" className="btn-primary" style={{ width: "100%", justifyContent: "center", marginTop: "10px" }} disabled={loading}>
                  {loading ? "Sending..." : "Send OTP"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp}>
                <p style={{ fontSize: "0.8rem", color: "#888", marginBottom: "15px" }}>Sent to {phone}</p>
                <input 
                  type="text" 
                  className="modal-input" 
                  placeholder="4-digit OTP" 
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  required
                  pattern="\d{4}"
                  title="Please enter the 4-digit OTP"
                />
                <button type="submit" className="btn-primary" style={{ width: "100%", justifyContent: "center", marginTop: "10px" }} disabled={loading}>
                  {loading ? "Verifying..." : "Verify & Login"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default Login;