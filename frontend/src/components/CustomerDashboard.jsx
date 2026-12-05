import React, { useContext, useState, useEffect, useRef } from 'react';
import {
  User, LogOut, ClipboardList, ShieldCheck, Star, CreditCard, Wrench
} from 'lucide-react';
import { AuthContext } from '../AuthContext';
import api from '../api';
import './CustomerDashboard.css';

// Import images from assets
import logoImage from '../assets/Homeservice_logo_2.png';
import computerImg from '../assets/computer.png';
import deepCleaningImg from '../assets/deepcleaning.png';
import electricianImg from '../assets/electrician.png';
import gardeningImg from '../assets/gardening.png';
import installationsImg from '../assets/installationservices.png';
import mechanicImg from '../assets/mechanic.png';
import painterImg from '../assets/painter.png';
import plumberImg from '../assets/plumber.png';
import acImg from '../assets/ac.png'; // Added AC image

import ImageUploader from './ImageUploader';

// Small "eyebrow" label
// Small "eyebrow" label matching Emerald Green theme
function Eyebrow({ children }) {
  return (
    <div className="dash-eyebrow" style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '15px', color: '#0f9f71', fontSize: '0.85rem', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '1px' }}>
      <span style={{ height: '2px', background: '#10b981', flex: '0 0 30px', borderRadius: '50px' }} />
      <span>{children}</span>
      <span style={{ height: '2px', background: '#10b981', flex: '0 0 30px', borderRadius: '50px' }} />
    </div>
  );
}

function CustomerDashboard() {
  const { logout } = useContext(AuthContext);

  const [view, setView] = useState('home');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef(null);

  const [services, setServices] = useState([]);
  const [myJobs, setMyJobs] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);

  const [bookingService, setBookingService] = useState(null);
  const [description, setDescription] = useState('');
  const [bookingLoading, setBookingLoading] = useState(false);
  const [bookingError, setBookingError] = useState('');

  const [selectedLocationId, setSelectedLocationId] = useState('');
  const [isAddingNewLocation, setIsAddingNewLocation] = useState(false);
  const [newLabel, setNewLabel] = useState('Home');
  const [newAddress, setNewAddress] = useState('');
  const [coordinates, setCoordinates] = useState(null);

  const [reviewsByJobId, setReviewsByJobId] = useState({});
  const [reviewModalJob, setReviewModalJob] = useState(null);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewHoverRating, setReviewHoverRating] = useState(0);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState('');

  const fetchDashboardData = async (isSilent = false) => {
    try {
      if (!isSilent) setLoading(true);
      const [servicesRes, jobsRes, locationsRes] = await Promise.all([
        api.get('/services'),
        api.get('/jobs'),
        api.get('/users/locations')
      ]);
      setServices(servicesRes.data);
      setMyJobs(jobsRes.data);
      setLocations(locationsRes.data);

      if (locationsRes.data.length > 0 && !selectedLocationId) {
        setSelectedLocationId(locationsRes.data[0].id);
      } else if (locationsRes.data.length === 0) {
        setIsAddingNewLocation(true);
      }

      fetchExistingReviews(jobsRes.data);
    } catch (error) {
      console.error("Error fetching dashboard data:", error);
    } finally {
      if (!isSilent) setLoading(false);
    }
  };

  const fetchExistingReviews = async (jobs) => {
    const workerIds = [...new Set(
      jobs.filter(j => j.status === 'completed' && j.worker_id).map(j => j.worker_id)
    )];
    if (workerIds.length === 0) return;

    try {
      const results = await Promise.all(
        workerIds.map(id => api.get(`/workers/${id}/reviews`).catch(() => ({ data: { reviews: [] } })))
      );
      const map = {};
      results.forEach(res => {
        (res.data.reviews || []).forEach(review => {
          map[review.job_id] = review;
        });
      });
      setReviewsByJobId(prev => ({ ...prev, ...map }));
    } catch (error) {
      console.error("Error fetching reviews:", error);
    }
  };

  useEffect(() => {
    fetchDashboardData();
    const interval = setInterval(() => { fetchDashboardData(true); }, 5000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getServiceName = (serviceId) => {
    const service = services.find(s => s.id === serviceId);
    return service ? service.name : `Service #${serviceId}`;
  };

  // Maps a service name to the images
  const getServiceImage = (name = '') => {
    const n = name.toLowerCase();
    // Added AC image logic
    if (n.includes('ac ') || n === 'ac' || n.includes('air condition')) return acImg;
    
    if (n.includes('computer') || n.includes('it')) return computerImg;
    if (n.includes('clean')) return deepCleaningImg;
    if (n.includes('electric')) return electricianImg;
    if (n.includes('garden') || n.includes('plant')) return gardeningImg;
    if (n.includes('install')) return installationsImg;
    if (n.includes('mechanic') || n.includes('car')) return mechanicImg;
    if (n.includes('paint')) return painterImg;
    if (n.includes('plumb') || n.includes('pipe') || n.includes('water')) return plumberImg;
    return null; 
  };

  const handleGetLocation = () => {
    if (!navigator.geolocation) {
      setBookingError("Geolocation is not supported by your browser");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoordinates({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        setBookingError('');
      },
      () => setBookingError("Unable to retrieve your location.")
    );
  };

  const handlePayConvenienceFee = async (job) => {
    try {
      const paymentResponse = await api.post(`/payments/create-convenience-order/${job.id}`);
      const options = {
        key: "rzp_test_TMjBZFkRMo2pyy",
        amount: paymentResponse.data.amount * 100,
        currency: "INR",
        name: "Home Ease",
        description: `Booking Fee for ${getServiceName(job.service_id)}`,
        order_id: paymentResponse.data.order_id,
        theme: { color: "#C9A227" },
        handler: async function () {
          alert("Payment Successful! Verifying with server...");
          try {
            await api.post('/payments/webhook', {
              event: "payment.captured",
              payload: { payment: { entity: { notes: { type: "convenience_fee", job_id: job.id } } } }
            });
          } catch (webhookErr) {
            console.error("Webhook failed:", webhookErr);
          }
          fetchDashboardData();
        }
      };
      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', function () { alert("Payment failed."); });
      rzp.open();
    } catch (err) {
      alert("Failed to initiate payment.");
    }
  };

  const handleBookService = async (e) => {
    e.preventDefault();
    setBookingLoading(true);
    setBookingError('');
    let finalLocationId = selectedLocationId;

    try {
      if (isAddingNewLocation) {
        if (!coordinates || !newAddress) return setBookingError("Capture GPS and enter address.");
        const locResponse = await api.post('/users/locations', {
          label: newLabel, address: newAddress, latitude: coordinates.latitude, longitude: coordinates.longitude, is_default: locations.length === 0
        });
        finalLocationId = locResponse.data.id;
      }
      const jobResponse = await api.post('/jobs', {
        service_id: bookingService.id, description, location_id: finalLocationId
      });

      setBookingService(null);
      setDescription('');
      setIsAddingNewLocation(false);
      setCoordinates(null);
      setNewAddress('');

      await fetchDashboardData();
      setView('pastServices');
      handlePayConvenienceFee(jobResponse.data);
    } catch (err) {
      setBookingError(err.response?.data?.detail || "Failed to book service.");
    } finally {
      setBookingLoading(false);
    }
  };

  const handleCancelJob = async (jobId) => {
    if (window.confirm("Are you sure you want to cancel this request?")) {
      try {
        await api.patch(`/jobs/${jobId}/status`, { status: "cancelled" });
        alert("Job cancelled successfully.");
        fetchDashboardData();
      } catch (err) {
        alert(err.response?.data?.detail || "Could not cancel job.");
      }
    }
  };

  const handleAcceptQuote = async (jobId) => {
    if (window.confirm("Do you agree to this final price? Work will begin immediately.")) {
      try {
        await api.patch(`/jobs/${jobId}/accept-quote`);
        alert("Price accepted! The worker will now begin.");
        fetchDashboardData();
      } catch (err) {
        alert(err.response?.data?.detail || "Could not accept quote.");
      }
    }
  };

  const openReviewModal = (job) => {
    setReviewModalJob(job);
    setReviewRating(0);
    setReviewHoverRating(0);
    setReviewComment('');
    setReviewError('');
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    if (reviewRating < 1) {
      setReviewError("Please select a star rating.");
      return;
    }
    setReviewLoading(true);
    setReviewError('');
    try {
      const res = await api.post(`/jobs/${reviewModalJob.id}/review`, {
        rating: reviewRating,
        comment: reviewComment.trim() || null
      });
      setReviewsByJobId(prev => ({ ...prev, [reviewModalJob.id]: res.data }));
      setReviewModalJob(null);
    } catch (err) {
      setReviewError(err.response?.data?.detail || "Failed to submit review.");
    } finally {
      setReviewLoading(false);
    }
  };

  // Modern Progress Stepper using the custom CSS
  const renderStepper = (status) => {
    const stages = ['requested', 'assigned', 'in_progress', 'completed'];
    const currentIndex = stages.indexOf(status);

    if (status === 'cancelled') {
      return (
        <div className="action-alert-banner" style={{ marginTop: '1rem', padding: '0.75rem', justifyContent: 'center' }}>
          🚫 This request was cancelled.
        </div>
      );
    }

    const labels = {
      requested: 'Searching',
      assigned: 'Assigned',
      in_progress: 'Working',
      completed: 'Done'
    };

    return (
      <div className="progress-stepper">
        {stages.map((stage, idx) => {
          let barClass = "step-bar";
          if (idx < currentIndex) barClass += " done";
          if (idx === currentIndex) barClass += " active";
          if (status === 'completed') barClass += " done"; // Make all green if done

          return (
            <div className="step-col" key={stage}>
              <div className={barClass}></div>
              <span className={`step-label ${idx <= currentIndex ? 'active-label' : ''}`}>{labels[stage]}</span>
            </div>
          );
        })}
      </div>
    );
  };

  // Status Badge Mapper
  const getStatusBadge = (status) => {
    switch (status) {
      case 'requested': return <span className="badge-assigned" style={{ background: '#3b82f6' }}>Requested</span>;
      case 'assigned': return <span className="badge-assigned" style={{ background: '#8b5cf6' }}>Assigned</span>;
      case 'in_progress': return <span className="badge-in-progress">In Progress</span>;
      case 'completed': return <span className="badge-completed">Completed</span>;
      case 'cancelled': return <span className="badge-cancelled">Cancelled</span>;
      default: return <span className="badge-in-progress">{status}</span>;
    }
  };

  return (
    <div className="customer-app dashboard-container">
      <nav className="customer-navbar">
        <div className="nav-brand">
          <img src={logoImage} alt="Home Ease Logo" className="nav-logo" />
          <div className="brand-text">
            <h1 className="brand-title">HOME EASE</h1>
            <span className="brand-tagline">Services at your doorstep</span>
          </div>
        </div>

        <div className="profile-menu-wrapper" ref={profileMenuRef}>
      <button
  className="logout-button"
  onClick={() => setProfileMenuOpen(open => !open)}
  aria-haspopup="true"
  aria-expanded={profileMenuOpen}
  style={{
    backgroundColor: '#ffffff',
    border: '2px solid #0fa676',
    borderRadius: '16px',
    width: '50px',
    height: '50px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    padding: 0
  }}
>
  <User
    style={{
      width: '24px',
      height: '24px',
      minWidth: '24px',
      minHeight: '24px',
      stroke: '#0fa676',
      strokeWidth: 2.5,
      color: '#0fa676'
    }}
  />
</button>
 {profileMenuOpen && (
  <div className="profile-dropdown" role="menu">
    <button
      onClick={() => { setView('pastServices'); setProfileMenuOpen(false); }}
    >
      <ClipboardList size={18} color="#10b981" /> My Bookings
    </button>
    <hr />
    <button
      style={{ color: '#ef4444' }}
      onClick={logout}
    >
      <LogOut size={18} color="#ef4444" /> Log Out
    </button>
  </div>
)}
         
        </div>
      </nav>

      <main className="customer-main">
        {/* Modern Tab Navigation */}
        <div className="tab-navigation">
          <button 
            className={`tab-item ${view === 'home' ? 'active' : ''}`} 
            onClick={() => setView('home')}
          >
            <Wrench size={16} /> Book a Service
          </button>
          <button 
            className={`tab-item ${view === 'pastServices' ? 'active' : ''}`} 
            onClick={() => setView('pastServices')}
          >
            <ClipboardList size={16} /> My Bookings
          </button>
        </div>
        {view === 'home' && (
  <div className="home-hero" style={{ marginBottom: '2rem', textAlign: 'center', padding: '2rem 1rem' }}>
    <Eyebrow>Book a trusted professional</Eyebrow>
    <h1 style={{ fontSize: '2.8rem', fontWeight: 900, color: '#12372c', margin: '0.5rem 0' }}>
      What needs doing today?
    </h1>
    <p style={{ color: '#64748b', fontSize: '1.1rem', maxWidth: '550px', margin: '0 auto 1.5rem' }}>
      Pick a category below and we'll line up a verified, highly-rated professional near you.
    </p>
    <div style={{ display: 'flex', justifyContent: 'center', gap: '1.5rem', flexWrap: 'wrap', color: '#10b981', fontSize: '0.95rem', fontWeight: 600 }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'white', padding: '8px 16px', borderRadius: '30px', boxShadow: '0 4px 15px rgba(16,185,129,0.08)' }}>
        <ShieldCheck size={18} color="#10b981" /> Verified pros
      </span>
      <span style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'white', padding: '8px 16px', borderRadius: '30px', boxShadow: '0 4px 15px rgba(16,185,129,0.08)' }}>
        <Star size={18} color="#10b981" fill="#10b981" /> 4.9 rated
      </span>
      <span style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'white', padding: '8px 16px', borderRadius: '30px', boxShadow: '0 4px 15px rgba(16,185,129,0.08)' }}>
        <CreditCard size={18} color="#10b981" /> Pay after it's done
      </span>
    </div>
  </div>
)}
        

        {loading ? (
          <div className="skeleton-loader">
            <p>Loading your dashboard...</p>
          </div>
        ) : (
          <>
            {view === 'home' && (
              <div className="selection-grid">
                {services.map(service => {
                  const imageSrc = getServiceImage(service.name);
                  
                  return (
                    <div
                      key={service.id}
                      className="service-card-with-image"
                      role="button"
                      tabIndex={0}
                      onClick={() => setBookingService(service)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setBookingService(service);
                        }
                      }}
                    >
                      <div className="service-card-img-container">
                        {imageSrc ? (
                          <img src={imageSrc} alt={service.name} className="service-card-img" />
                        ) : (
                          <div className="service-card-img-placeholder">No Image Available</div>
                        )}
                      </div>
                      
                      <div className="service-card-content">
                        <h3>{service.name}</h3>
                        <button
                          className="book-service-btn"
                          onClick={(e) => { 
                            e.stopPropagation(); 
                            setBookingService(service); 
                          }}
                        >
                          Book Service
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Revamped Past Services View */}
            {view === 'pastServices' && (
              <div className="jobs-list">
                {myJobs.length > 0 ? (
                  myJobs.map(job => (
                    <div key={job.id} className="job-execution-card">
                      <div className="card-top-bar">
                        <div className="card-title-wrap">
                          <h3>{getServiceName(job.service_id)}</h3>
                          <span className="ref-code">Requested: {new Date(job.created_at).toLocaleDateString()}</span>
                        </div>
                        {getStatusBadge(job.status)}
                      </div>

                      {renderStepper(job.status)}

                      <div className="card-box" style={{ padding: '1rem', marginTop: '1.5rem', marginBottom: '0' }}>
                        
                        {/* Convenience Fee Payment */}
                        {job.is_convenience_fee_paid ? (
                          <div className="payment-success-banner" style={{ marginBottom: '1rem', padding: '0.75rem' }}>
                            ✓ ₹50 Booking Fee Paid
                          </div>
                        ) : (
                          job.status !== 'cancelled' && (
                            <button className="book-service-btn" style={{ marginBottom: '1rem' }} onClick={() => handlePayConvenienceFee(job)}>
                              Pay ₹50 Booking Fee
                            </button>
                          )
                        )}

                        {/* Quote Negotiation UI */}
                        {job.status === 'in_progress' && job.worker_quote && !job.is_quote_accepted && (
                          <div style={{ borderTop: '1px solid #232730', paddingTop: '1rem' }}>
                            <p style={{ color: '#d4af37', margin: '0 0 10px 0', fontWeight: 'bold', fontSize: '1.2rem' }}>
                              Worker Proposed Price: ₹{job.worker_quote}
                            </p>
                            <p style={{ color: '#94a3b8', fontSize: '0.9rem', marginBottom: '15px' }}>
                              Please review the price. You can negotiate in person before accepting.
                            </p>
                            <button className="checkout-btn" onClick={() => handleAcceptQuote(job.id)}>
                              Accept Price & Start Work
                            </button>
                          </div>
                        )}

                        {/* Accepted Quote UI & Photos */}
                        {job.is_quote_accepted && (
                          <div style={{ borderTop: '1px solid #232730', paddingTop: '1rem' }}>
                            <p style={{ color: '#10b981', margin: 0, fontWeight: 'bold' }}>
                              ✓ Price Accepted: ₹{job.final_price}
                            </p>
                            <p style={{ color: '#94a3b8', fontSize: '0.85rem', margin: '5px 0 15px 0' }}>
                              Work is underway. Pay when completed.
                            </p>
                            <ImageUploader
                              jobId={job.id}
                              existingImages={job.images}
                              onUploadSuccess={fetchDashboardData}
                            />
                          </div>
                        )}

                        {/* Cancel Button */}
                        {['requested', 'assigned', 'in_progress'].includes(job.status) && !job.is_quote_accepted && job.is_convenience_fee_paid && (
                          <button
                            onClick={() => handleCancelJob(job.id)}
                            className="btn-cancel"
                            style={{ width: '100%', marginTop: '1rem', borderColor: '#ef4444', color: '#ef4444' }}
                          >
                            Cancel Request
                          </button>
                        )}

                        {/* Ratings & Reviews (Completed Only) */}
                        {job.status === 'completed' && (
                          reviewsByJobId[job.id] ? (
                            <div className="ai-result-box" style={{ marginTop: '1rem' }}>
                              <p style={{ color: '#d4af37', fontSize: '0.8rem', fontWeight: 'bold', margin: '0 0 5px 0' }}>Your Review</p>
                              <StarDisplay rating={reviewsByJobId[job.id].rating} />
                              {reviewsByJobId[job.id].comment && (
                                <p style={{ color: '#f8fafc', fontStyle: 'italic', margin: '5px 0 0 0', fontSize: '0.9rem' }}>"{reviewsByJobId[job.id].comment}"</p>
                              )}
                            </div>
                          ) : (
                            <div style={{ borderTop: '1px solid #232730', paddingTop: '1rem', marginTop: '1rem' }}>
                              <button className="book-service-btn" style={{ background: 'transparent', border: '1px solid #d4af37', color: '#d4af37' }} onClick={() => openReviewModal(job)}>
                                ⭐ Rate this Service
                              </button>
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="empty-state">
                    <ClipboardList size={48} color="#334155" style={{ marginBottom: '1rem' }} />
                    <h3 style={{ margin: '0 0 0.5rem', color: '#f8fafc' }}>No bookings yet</h3>
                    <p style={{ margin: 0 }}>You haven't requested any jobs. Go to 'Book a Service' to get started.</p>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* Booking Modal Content */}
      {bookingService && (
        <div className="modal-backdrop" onClick={() => setBookingService(null)}>
          <div className="booking-modal-card" onClick={e => e.stopPropagation()}>
            <div className="modal-top">
              <h3 style={{ color: '#f8fafc', fontSize: '1.25rem', fontWeight: 800 }}>Book {bookingService.name}</h3>
              <button className="close-btn" onClick={() => setBookingService(null)}>✕</button>
            </div>
            
            {bookingError && <div className="action-alert-banner" style={{ padding: '0.75rem', fontSize: '0.85rem' }}>{bookingError}</div>}

            <form onSubmit={handleBookService}>
              <div className="input-field">
                <label>Describe the problem</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g., The pipe under the kitchen sink is leaking..."
                  required
                  rows="3"
                />
              </div>

              <div className="input-field">
                <label>Select Location</label>
                {locations.length > 0 && !isAddingNewLocation ? (
                  <>
                    <div className="selection-grid" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1rem' }}>
                      {locations.map(loc => (
                        <div
                          key={loc.id}
                          className={`selection-chip ${selectedLocationId === loc.id ? 'selected' : ''}`}
                          onClick={() => setSelectedLocationId(loc.id)}
                          style={{ display: 'block', padding: '1rem' }}
                        >
                          <div style={{ fontWeight: 'bold', color: '#f8fafc' }}>{loc.label || 'Saved Address'}</div>
                          <p style={{ margin: '5px 0 0', color: '#94a3b8', fontSize: '0.85rem' }}>{loc.address}</p>
                        </div>
                      ))}
                    </div>
                    <button type="button" className="btn-cancel" onClick={() => setIsAddingNewLocation(true)}>
                      + Add New Location
                    </button>
                  </>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
  <select
    value={newLabel}
    onChange={(e) => setNewLabel(e.target.value)}
  >
    <option value="Home">Home</option>
    <option value="Office">Office</option>
    <option value="Other">Other</option>
  </select>

  <textarea
    style={{ minHeight: '80px' }}
    value={newAddress}
    onChange={(e) => setNewAddress(e.target.value)}
    placeholder="Full Address (House, Street, Area)"
    required={isAddingNewLocation}
  />

  <button 
    type="button" 
    className="btn-submit" 
    style={{ background: '#eefcf5', color: '#0fa676', border: '1px solid #bce9d4' }} 
    onClick={handleGetLocation}
  >
    📍 {coordinates ? "GPS Captured ✓" : "Capture Current GPS"}
  </button>

  {locations.length > 0 && (
    <button type="button" className="btn-cancel" onClick={() => setIsAddingNewLocation(false)}>
      Cancel
    </button>
  )}
</div>
                )}
              </div>

              <div className="modal-footer-actions">
                <button type="button" className="btn-cancel" onClick={() => setBookingService(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-submit" disabled={bookingLoading}>
                  {bookingLoading ? "Processing..." : "Confirm Booking"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review Modal */}
      {reviewModalJob && (
        <div className="modal-backdrop" onClick={() => setReviewModalJob(null)}>
          <div className="booking-modal-card" onClick={e => e.stopPropagation()}>
            <div className="modal-top">
              <h3 style={{ color: '#f8fafc', fontSize: '1.25rem', fontWeight: 800 }}>Rate {getServiceName(reviewModalJob.service_id)}</h3>
              <button className="close-btn" onClick={() => setReviewModalJob(null)}>✕</button>
            </div>
            
            <p style={{ color: '#94a3b8', fontSize: '0.9rem', marginTop: '-10px', marginBottom: '20px' }}>
              How was your experience with this service?
            </p>

            {reviewError && <div className="action-alert-banner" style={{ padding: '0.75rem', fontSize: '0.85rem' }}>{reviewError}</div>}

            <form onSubmit={handleSubmitReview}>
              <div style={{ fontSize: '2.5rem', cursor: 'pointer', marginBottom: '1.5rem', display: 'flex', justifyContent: 'center', gap: '0.5rem' }}>
                {[1, 2, 3, 4, 5].map(star => (
                  <span
                    key={star}
                    onClick={() => setReviewRating(star)}
                    onMouseEnter={() => setReviewHoverRating(star)}
                    onMouseLeave={() => setReviewHoverRating(0)}
                    style={{ color: star <= (reviewHoverRating || reviewRating) ? '#d4af37' : '#334155', transition: 'color 0.2s' }}
                  >
                    ★
                  </span>
                ))}
              </div>

              <div className="input-field">
                <label>Add a comment (optional)</label>
                <textarea
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Tell us how the service went..."
                  rows="3"
                />
              </div>

              <div className="modal-footer-actions">
                <button type="button" className="btn-cancel" onClick={() => setReviewModalJob(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-submit" disabled={reviewLoading}>
                  {reviewLoading ? "Submitting..." : "Submit Review"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function StarDisplay({ rating }) {
  return (
    <span style={{ display: 'flex', gap: '2px', margin: '5px 0' }}>
      {[1, 2, 3, 4, 5].map(star => (
        <span key={star} style={{ color: star <= rating ? '#d4af37' : '#334155', fontSize: '1.2rem' }}>★</span>
      ))}
    </span>
  );
}

export default CustomerDashboard;