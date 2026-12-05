import React, { useState } from 'react';
import api from '../api';
import './ProfileModal.css';

function ProfileModal({ onComplete }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('customer'); // Default to customer
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      // Calls PUT /api/users/profile
      await api.put('/users/profile', {
        name,
        email,
        role
      });
      
      // Notify parent component that profile is now complete
      onComplete(role);
    } catch (err) {
      console.error(err);
      setError(err.response?.data?.detail || "Failed to update profile.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="profile-modal-overlay">
      <div className="profile-modal-content">
        <h2>Complete Your Profile</h2>
        <p>Please tell us a bit about yourself to continue booking or providing services.</p>
        
        {error && <p style={{ color: "#ff4444", fontSize: "0.9rem" }}>{error}</p>}
        
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label style={{ color: '#aaa', fontSize: '0.85rem' }}>Full Name</label>
            <input 
              type="text" 
              className="modal-input" 
              style={{ width: '100%', margin: '5px 0 15px 0' }}
              placeholder="e.g. John Doe"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label style={{ color: '#aaa', fontSize: '0.85rem' }}>Email Address</label>
            <input 
              type="email" 
              className="modal-input" 
              style={{ width: '100%', margin: '5px 0 15px 0' }}
              placeholder="e.g. john@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label style={{ color: '#aaa', fontSize: '0.85rem' }}>I want to:</label>
            <select 
              className="role-select" 
              value={role} 
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="customer">Book Services (Customer)</option>
              <option value="worker">Work & Provide Services (Worker)</option>
            </select>
          </div>

          <button type="submit" className="btn-primary" style={{ width: "100%", justifyContent: "center", marginTop: "10px" }} disabled={loading}>
            {loading ? "Saving..." : "Save & Continue"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default ProfileModal;