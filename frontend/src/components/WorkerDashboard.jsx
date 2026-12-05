import React, { useContext, useState, useEffect } from 'react';
import { AuthContext } from '../AuthContext';
import api from '../api';
import ImageUploader from './ImageUploader';
import logoImage from '../assets/Homeservice_logo_2.png';
import './WorkerDashboard.css';

import { 
  Briefcase, CheckCircle2, AlertTriangle, ShieldCheck, 
  MapPin, Wrench, Star, LogOut, Sparkles, 
  QrCode, Zap, RefreshCw, XCircle, Phone, FileText, Compass, Lock,
  XOctagon, AlertCircle
} from 'lucide-react';

function WorkerDashboard() {
  const { logout } = useContext(AuthContext);

  const [activeTab, setActiveTab] = useState('active_jobs'); 
  const [myJobs, setMyJobs] = useState([]);
  const [availableJobs, setAvailableJobs] = useState([]);
  const [allServices, setAllServices] = useState([]);
  const [selectedSkills, setSelectedSkills] = useState([]);
  
  const [selectedPlan, setSelectedPlan] = useState('1_month');
  
  const [loading, setLoading] = useState(true);
  const [qrLinks, setQrLinks] = useState({});
  const [paymentSuccessToast, setPaymentSuccessToast] = useState('');

  const [workerStats, setWorkerStats] = useState({
    rating: 0,
    totalReviews: 0,
    daysLeft: 0,
    isExpired: true,
    completedJobs: 0,
    isOnline: false
  });

  // --- NEW STATES FOR REVIEWS ---
  const [reviewsList, setReviewsList] = useState([]);
  const [showReviewsModal, setShowReviewsModal] = useState(false);

  const [incomingJob, setIncomingJob] = useState(null);
  const [quotingJob, setQuotingJob] = useState(null);
  const [quotePrice, setQuotePrice] = useState('');
  const [quoteDescription, setQuoteDescription] = useState('');
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [geminiEvaluation, setGeminiEvaluation] = useState(null);

  const token = localStorage.getItem('token');
  const workerId = token ? JSON.parse(atob(token.split('.')[1])).sub : null;

  const fetchWorkerData = async (isSilent = false) => {
    try {
      if (!isSilent) setLoading(true);
      const [jobsRes, availableRes, servicesRes, profileRes, reviewsRes, mySkillsRes] = await Promise.all([
        api.get('/jobs'),
        api.get('/jobs/available').catch(() => ({ data: [] })),
        api.get('/services'),
        api.get('/workers/profile').catch(() => ({ data: {} })),
        api.get(`/workers/${workerId}/reviews`).catch(() => ({ data: { average_rating: 0, total_reviews: 0, reviews: [] } })),
        api.get('/workers/services').catch(() => ({ data: [] }))
      ]);

      const jobsData = jobsRes.data || [];
      setMyJobs(jobsData);
      setAvailableJobs(availableRes.data || []);
      setAllServices(servicesRes.data || []);
      
      // Save the array of reviews for the modal
      setReviewsList(reviewsRes.data.reviews || []);

      if (mySkillsRes.data && mySkillsRes.data.length > 0) {
        const savedSkillIds = mySkillsRes.data.map(skill => 
          typeof skill === 'object' ? skill.id : skill
        );
        setSelectedSkills(savedSkillIds);
      }

      const completedCount = jobsData.filter(job => job.status === 'completed').length;

      let daysLeft = 0;
      let isExpired = true;
      const expiryDateString = profileRes.data.subscription_expires_at;

      if (expiryDateString) {
        const expiryDate = new Date(expiryDateString);
        const now = new Date();
        const diffTime = expiryDate - now;
        daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        isExpired = daysLeft <= 0;
      }

      setWorkerStats({
        rating: reviewsRes.data.average_rating || 0,
        totalReviews: reviewsRes.data.total_reviews || 0,
        daysLeft: daysLeft > 0 ? daysLeft : 0,
        isExpired: isExpired,
        completedJobs: completedCount,
        isOnline: profileRes.data.is_online || false
      });

    } catch (error) {
      console.error("Error fetching worker dashboard data:", error);
    } finally {
      if (!isSilent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchWorkerData();
    if (!workerId) return;

    let ws = null;
    let reconnectInterval = null;
    let isComponentMounted = true; 

    const connectWebSocket = () => {
      ws = new WebSocket(`ws://localhost:8001/ws/workers/${workerId}`);

      ws.onopen = () => {
        if (reconnectInterval) {
          clearTimeout(reconnectInterval);
          reconnectInterval = null;
        }
        if (!isComponentMounted) {
          ws.close();
        }
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.event === "new_job_available") {
            setIncomingJob(data);
            fetchWorkerData();
          }
        } catch (e) {
          console.error("WebSocket parsing error", e);
        }
      };

      ws.onclose = (event) => {
        if (!isComponentMounted) return; 
        reconnectInterval = setTimeout(() => {
          if (isComponentMounted) connectWebSocket();
        }, 3000);
      };
    };

    connectWebSocket();

    return () => {
      isComponentMounted = false; 
      if (reconnectInterval) clearTimeout(reconnectInterval);
      if (ws) {
        ws.onclose = null; 
        if (ws.readyState === 1) ws.close();
      }
    };
  }, [workerId]);

  useEffect(() => {
    const awaitingJobs = myJobs.filter(j => j.status === 'in_progress' && qrLinks[j.id]);
    if (awaitingJobs.length === 0) return;

    const pollInterval = setInterval(async () => {
      for (const job of awaitingJobs) {
        try {
          const res = await api.get(`/payments/check-status/${job.id}`);
          if (res.data.is_completed) {
            setQrLinks(prev => {
              const updated = { ...prev };
              delete updated[job.id];
              return updated;
            });
            setPaymentSuccessToast(`🎉 Payment Successful! Job #${job.id.substring(0,6)} completed.`);
            setTimeout(() => setPaymentSuccessToast(''), 5000);
            try {
              await api.patch(`/jobs/${job.id}/status`, { status: "completed" });
            } catch (patchErr) {}
            await fetchWorkerData(true);
          }
        } catch (err) {}
      }
    }, 3500);

    return () => clearInterval(pollInterval);
  }, [myJobs, qrLinks]);

  const handleToggleOnline = async () => {
    try {
      const newStatus = !workerStats.isOnline;
      await api.patch('/workers/status', { is_online: newStatus });
      setWorkerStats(prev => ({ ...prev, isOnline: newStatus }));
    } catch (err) {
      alert("Failed to update status.");
    }
  };

  const handleAcceptJob = async (jobId) => {
    try {
      await api.patch(`/jobs/${jobId}/status`, { status: "assigned" });
      setIncomingJob(null);
      await fetchWorkerData();
    } catch (error) {
      alert(error.response?.data?.detail || "Failed to accept job.");
      setIncomingJob(null);
    }
  };

  const handleArrival = async (jobId) => {
    try {
      await api.patch(`/jobs/${jobId}/status`, { status: "in_progress" });
      await fetchWorkerData();
    } catch (error) {
      alert(error.response?.data?.detail || "Failed to update arrival status.");
    }
  };

  const openQuoteModal = (job) => {
    setQuotingJob(job);
    setQuoteDescription(job.description || '');
    setQuotePrice(job.worker_quote || '');
    setGeminiEvaluation(null);
  };

  const handleEvaluateQuote = async (e) => {
    e.preventDefault();
    if (!quotePrice || parseFloat(quotePrice) <= 0) {
      alert("Please enter a valid quote price.");
      return;
    }

    setQuoteLoading(true);
    try {
      const formData = new FormData();
      formData.append('service_id', quotingJob.service_id);
      formData.append('description', quoteDescription);
      formData.append('worker_quote', quotePrice);

      const geminiRes = await api.post('/jobs/estimate-price', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setGeminiEvaluation(geminiRes.data);
    } catch (error) {
      alert(error.response?.data?.detail || "AI evaluation failed.");
    } finally {
      setQuoteLoading(false);
    }
  };

  const handleConfirmSendQuote = async () => {
    setQuoteLoading(true);
    try {
      await api.patch(`/jobs/${quotingJob.id}/quote`, {
        worker_quote: parseFloat(quotePrice)
      });
      alert("Quote sent to customer! Waiting for customer acceptance.");
      setQuotingJob(null);
      setGeminiEvaluation(null);
      await fetchWorkerData();
    } catch (error) {
      alert(error.response?.data?.detail || "Failed to send quote.");
    } finally {
      setQuoteLoading(false);
    }
  };

  const handleGenerateQR = async (job) => {
    const hasBefore = (job.images || []).some(i => i.type === 'before');
    const hasAfter = (job.images || []).some(i => i.type === 'after');

    if (!hasBefore || !hasAfter) {
      alert("Please upload all required completion photos (before and after) before generating the payment QR.");
      return;
    }

    try {
      const res = await api.post(`/payments/generate-qr/${job.id}`);
      setQrLinks(prev => ({ ...prev, [job.id]: res.data.url }));
    } catch (err) {
      alert(err.response?.data?.detail || "Failed to generate QR.");
    }
  };

  const handleManualPaymentConfirm = async (job) => {
    try {
      await api.patch(`/jobs/${job.id}/status`, { status: "completed" });
      
      setQrLinks(prev => {
        const updated = { ...prev };
        delete updated[job.id];
        return updated;
      });

      setPaymentSuccessToast(`✅ Job #${job.id.substring(0,4).toUpperCase()} completed successfully!`);
      setTimeout(() => setPaymentSuccessToast(''), 5000);
      
      await fetchWorkerData(true);
    } catch (err) {
      console.error("Completion error:", err);
      alert(err.response?.data?.detail || "Failed to complete job manually.");
    }
  };

  const handlePaySubscription = async () => {
    try {
      const orderRes = await api.post('/workers/subscribe', { plan: selectedPlan });
      const options = {
        key: "rzp_test_TMjBZFkRMo2pyy",
        amount: orderRes.data.amount * 100,
        currency: "INR",
        name: "Home Ease",
        description: `Worker Subscription (${selectedPlan.replace('_', ' ')})`,
        order_id: orderRes.data.order_id,
        theme: { color: "#D4AF37" },
        handler: async function () {
          try {
            await api.post('/payments/webhook', {
              event: "payment.captured",
              payload: { 
                payment: { 
                  entity: { 
                    notes: { 
                      type: "subscription", 
                      worker_id: workerId,
                      plan: selectedPlan 
                    } 
                  } 
                } 
              }
            });
            await fetchWorkerData();
          } catch (err) {
            alert("Failed to sync payment with server.");
          }
        }
      };
      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch (err) {
      alert("Failed to start payment.");
    }
  };

  const toggleSkill = (serviceId) => {
    setSelectedSkills(prev => 
      prev.includes(serviceId) ? prev.filter(id => id !== serviceId) : [...prev, serviceId]
    );
  };

  const handleUpdateSkills = async () => {
    try {
      await api.put('/workers/services', { service_ids: selectedSkills });
      alert("Services updated successfully!");
      fetchWorkerData();
    } catch (err) {
      alert("Failed to update services.");
    }
  };

  const openGoogleMaps = (lat, lng) => {
    if (lat && lng) {
      window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`, '_blank');
    } else {
      alert("Coordinates not available.");
    }
  };

  const getServiceName = (serviceId) => {
    const s = allServices.find(item => item.id === serviceId);
    return s ? s.name : `Service #${serviceId}`;
  };

  const activeJobs = myJobs.filter(j => ['assigned', 'in_progress'].includes(j.status));
  const completedJobs = myJobs.filter(j => j.status === 'completed');
  const cancelledJobs = myJobs.filter(j => j.status === 'cancelled');

  return (
    <div className="worker-app">
      <nav className="worker-navbar">
        <div className="nav-brand">
          <img src={logoImage} alt="Home Ease Logo" className="nav-logo" />
          <div className="brand-text">
            <span className="brand-title">HOME EASE</span>
            <span className="brand-tagline">SERVICES AT YOUR DOORSTEP</span>
          </div>
        </div>

        <div className="nav-actions">
          {!workerStats.isExpired && (
            <div className="status-pill-container">
              <span className={`status-dot ${workerStats.isOnline ? 'online' : 'offline'}`}></span>
              <span className="status-text">{workerStats.isOnline ? 'ONLINE' : 'OFFLINE'}</span>
              <button onClick={handleToggleOnline} className="toggle-btn">
                {workerStats.isOnline ? 'Go Offline' : 'Go Online'}
              </button>
            </div>
          )}
          <button onClick={logout} className="logout-button" title="Logout">
            <LogOut className="w-4 h-4" />
            <span>Logout</span>
          </button>
        </div>
      </nav>

      <main className="worker-main">
        {paymentSuccessToast && (
          <div className="payment-success-banner">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{paymentSuccessToast}</span>
          </div>
        )}

        {workerStats.isExpired && !loading && (
          <div className="subscription-alert-banner">
            <div className="alert-content">
              <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
              <div>
                <h4>Subscription Expired</h4>
                <p>Renew your plan to continue accepting incoming job requests.</p>
              </div>
            </div>
            <button onClick={() => setActiveTab('services')} className="renew-btn">Renew Now</button>
          </div>
        )}

        <div className="stats-container">
          <div className="stat-box">
            <div className="stat-icon-wrap gold">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="stat-details">
              <span className="stat-title">Subscription</span>
              <span className={`stat-num ${workerStats.isExpired ? 'expired-text' : 'active-text'}`}>
                {workerStats.isExpired ? 'Expired' : `${workerStats.daysLeft} Days`}
              </span>
            </div>
          </div>
          
          {/* UPDATED: Rating box is now clickable and opens the reviews modal */}
          <div 
            className="stat-box" 
            onClick={() => setShowReviewsModal(true)} 
            style={{ cursor: 'pointer' }}
            title="Click to view customer reviews"
          >
            <div className="stat-icon-wrap amber">
              <Star className="w-5 h-5" />
            </div>
            <div className="stat-details">
              <span className="stat-title">Rating ({workerStats.totalReviews})</span>
              <span className="stat-num">
                ⭐ {workerStats.rating ? workerStats.rating.toFixed(1) : '5.0'}
              </span>
            </div>
          </div>

          <div className="stat-box">
            <div className="stat-icon-wrap emerald">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="stat-details">
              <span className="stat-title">Completed Jobs</span>
              <span className="stat-num">{workerStats.completedJobs}</span>
            </div>
          </div>
        </div>

        <div className="tab-navigation">
          <button className={`tab-item ${activeTab === 'active_jobs' ? 'active' : ''}`} onClick={() => setActiveTab('active_jobs')}>
            <Briefcase className="w-4 h-4" /> Active Jobs ({activeJobs.length})
          </button>
          <button className={`tab-item ${activeTab === 'completed_jobs' ? 'active' : ''}`} onClick={() => setActiveTab('completed_jobs')}>
            <CheckCircle2 className="w-4 h-4" /> Completed Jobs ({completedJobs.length})
          </button>
          <button className={`tab-item ${activeTab === 'cancelled_jobs' ? 'active' : ''}`} onClick={() => setActiveTab('cancelled_jobs')}>
            <XOctagon className="w-4 h-4" /> Cancelled Jobs ({cancelledJobs.length})
          </button>
          <button className={`tab-item ${activeTab === 'services' ? 'active' : ''}`} onClick={() => setActiveTab('services')}>
            <Wrench className="w-4 h-4" /> Services & Subscription
          </button>
        </div>

        {loading ? (
          <div className="skeleton-loader">
            <RefreshCw className="w-6 h-6 animate-spin text-amber-400" />
            <span>Loading task telemetry...</span>
          </div>
        ) : (
          <>
            {activeTab === 'active_jobs' && (
              <div className="my-jobs-section">
                {availableJobs.length > 0 && (
                  <div className="available-jobs-container" style={{ marginBottom: '2rem' }}>
                    <h3 style={{ color: '#d4af37', marginBottom: '1rem', borderBottom: '1px solid #333', paddingBottom: '0.5rem' }}>
                      New Job Requests ({availableJobs.length})
                    </h3>
                  {availableJobs.map(job => (
                    <div key={job.id} className="job-card">
                      <div className="job-card-header">
                        <div>
                          <h3 className="job-title">{getServiceName(job.service_id)}</h3>
                          <span className="sub-text" style={{ fontSize: '13px', margin: 0 }}>
                            Ref #HE-{job.id.substring(0, 4).toUpperCase()}
                          </span>
                        </div>
                        <span className="status-badge pending">NEW REQUEST</span>
                      </div>
                      <div className="customer-info">
                        <div className="info-box">
                          <MapPin className="w-5 h-5 text-emerald-600 shrink-0" />
                          <div>
                            <h5>Location</h5>
                            <p>{job.address}</p>
                          </div>
                        </div>
                        {job.description && (
                          <div className="info-box">
                            <FileText className="w-5 h-5 text-emerald-600 shrink-0" />
                            <div>
                              <h5>Notes</h5>
                              <p>{job.description}</p>
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="job-actions">
                        <button onClick={() => handleAcceptJob(job.id)} className="accept-btn">
                          Accept Job Request
                        </button>
                      </div>
                    </div>
                  ))}
                  </div>
                )}

                {activeJobs.length > 0 ? (
                  <>
                    <h3 style={{ color: '#fff', marginBottom: '1rem', borderBottom: '1px solid #333', paddingBottom: '0.5rem' }}>
                      My Active Assignments ({activeJobs.length})
                    </h3>
                  {activeJobs.map(job => {
                    const beforeImg = job.images?.find(i => i.type === 'before');
                    const afterImg = job.images?.find(i => i.type === 'after');
                    const isPhotosComplete = Boolean(beforeImg && afterImg);

                    return (
                      <div key={job.id} className="job-card">
                        <div className="job-card-header">
                          <div>
                            <h3 className="job-title">{getServiceName(job.service_id)}</h3>
                            <span className="sub-text" style={{ fontSize: '13px', margin: 0 }}>
                              Ref #HE-{job.id.substring(0, 4).toUpperCase()}
                            </span>
                          </div>
                          <span className={`status-badge ${job.status === 'assigned' ? 'pending' : 'active'}`}>
                            {job.status.replace('_', ' ').toUpperCase()}
                          </span>
                        </div>
                        <div className="customer-info">
                          <div className="info-box">
                            <div className="stat-icon-wrap emerald" style={{ width: 42, height: 42 }}>
                              <span style={{ fontWeight: 800, fontSize: '16px' }}>
                                {job.customer_name 
                                  ? job.customer_name.split(' ').map(p => p[0]).join('').toUpperCase().substring(0, 2)
                                  : 'CU'}
                              </span>
                            </div>
                            <div>
                              <h5>Customer</h5>
                              <p>{job.customer_name || 'Verified Customer'}</p>
                            </div>
                          </div>
                          {job.customer_phone && (
                            <div className="info-box">
                              <Phone className="w-5 h-5 text-emerald-600 shrink-0" />
                              <div>
                                <h5>Contact Phone</h5>
                                <p>
                                  <a href={`tel:${job.customer_phone}`} style={{ color: '#10b981', textDecoration: 'none' }}>
                                    {job.customer_phone}
                                  </a>
                                </p>
                              </div>
                            </div>
                          )}
                          <div className="info-box">
                            <MapPin className="w-5 h-5 text-emerald-600 shrink-0" />
                            <div>
                              <h5>Location</h5>
                              <p>{job.address}</p>
                            </div>
                          </div>
                          {job.description && (
                            <div className="info-box">
                              <FileText className="w-5 h-5 text-emerald-600 shrink-0" />
                              <div>
                                <h5>Notes</h5>
                                <p>{job.description}</p>
                              </div>
                            </div>
                          )}
                        </div>
                        <div className="job-actions">
                          <button 
                            onClick={() => openGoogleMaps(job.latitude, job.longitude)} 
                            className="reject-btn" 
                            style={{ borderColor: '#10b981', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                          >
                            <Compass className="w-4 h-4" /> Open Directions
                          </button>
                          {job.status === 'assigned' && (
                            <button onClick={() => handleArrival(job.id)} className="accept-btn">
                              Mark Arrival On-Site
                            </button>
                          )}
                        </div>
                        {job.status === 'in_progress' && !job.is_quote_accepted && (
                          <div style={{ marginTop: '1rem' }}>
                            {job.worker_quote && (
                              <p style={{ fontSize: '14px', color: '#059669', marginBottom: '8px', fontWeight: 600 }}>
                                Submitted Quote: ₹{job.worker_quote} (Awaiting customer response)
                              </p>
                            )}
                            <button onClick={() => openQuoteModal(job)} className="accept-btn">
                              {job.worker_quote ? "Update Price Quote" : "Submit On-Site Quote"}
                            </button>
                          </div>
                        )}
                        {job.status === 'in_progress' && job.is_quote_accepted && (
                          <div style={{ marginTop: '1.5rem', paddingTop: '1.5rem', borderTop: '1px solid #d8eee4' }}>
                            <ImageUploader 
                              jobId={job.id} 
                              existingImages={job.images} 
                              onUploadSuccess={fetchWorkerData} 
                            />
                            {!qrLinks[job.id] ? (
                              <button 
                                onClick={() => handleGenerateQR(job)} 
                                disabled={!isPhotosComplete}
                                className="accept-btn"
                                style={{ marginTop: '1.25rem', opacity: isPhotosComplete ? 1 : 0.6 }}
                              >
                                {isPhotosComplete ? "Generate Payment QR" : "Upload Before & After Photos to Generate QR"}
                              </button>
                            ) : (
                              <div style={{ textAlign: 'center', marginTop: '1.5rem', padding: '1.5rem', background: '#ecfdf5', borderRadius: '18px', border: '1px solid #a7f3d0' }}>
                                <h4 style={{ color: '#065f46', marginBottom: '0.75rem', fontSize: '18px' }}>
                                  Collect Payment: ₹{job.final_price || job.worker_quote}
                                </h4>
                                <img 
                                  src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(qrLinks[job.id])}`} 
                                  alt="Payment QR" 
                                  style={{ borderRadius: '12px', marginBottom: '1.25rem', border: '1px solid #d8eee4' }}
                                />
                                
                                <div>
                                  <button 
                                    onClick={() => handleManualPaymentConfirm(job)}
                                    className="accept-btn"
                                    style={{
                                      width: '100%',
                                      maxWidth: '320px',
                                      margin: '0 auto',
                                      display: 'block',
                                      backgroundColor: '#10b981',
                                      color: 'white'
                                    }}
                                  >
                                    Confirm Payment Received & Complete Job
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  </>
                ) : (
                  availableJobs.length === 0 && (
                    <div className="empty-state">
                      <Briefcase className="w-10 h-10 text-slate-600 mb-2" />
                      <p>No active assignments or new requests at the moment.</p>
                    </div>
                  )
                )}
              </div>
            )}

            {activeTab === 'completed_jobs' && (
              <div className="my-jobs-section">
                {completedJobs.length > 0 ? (
                  completedJobs.map(job => (
                    <div key={job.id} className="job-execution-card">
                      <div className="card-top-bar">
                        <div className="card-title-wrap">
                          <h3>{getServiceName(job.service_id)}</h3>
                          <span className="ref-code">Ref #HE-{job.id.substring(0, 4).toUpperCase()}</span>
                        </div>
                        <span className="badge-completed">Completed & Paid</span>
                      </div>
                      <div className="details-list">
                        <div className="detail-row">
                          <span className="label"><MapPin className="w-4 h-4 text-amber-400" /> Location</span>
                          <span className="value">{job.address}</span>
                        </div>
                        <div className="detail-row">
                          <span className="label"><CheckCircle2 className="w-4 h-4 text-emerald-400" /> Total Paid</span>
                          <span className="value" style={{ color: '#34d399' }}>₹{job.final_price || job.worker_quote}</span>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="empty-state">
                    <CheckCircle2 className="w-10 h-10 text-slate-600 mb-2" />
                    <p>No completed jobs recorded yet.</p>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'cancelled_jobs' && (
              <div className="my-jobs-section">
                {cancelledJobs.length > 0 ? (
                  cancelledJobs.map(job => (
                    <div key={job.id} className="job-execution-card" style={{ opacity: 0.8 }}>
                      <div className="card-top-bar">
                        <div className="card-title-wrap">
                          <h3>{getServiceName(job.service_id)}</h3>
                          <span className="ref-code">Ref #HE-{job.id.substring(0, 4).toUpperCase()}</span>
                        </div>
                        <span className="badge-cancelled">Cancelled</span>
                      </div>
                      <div className="details-list">
                        <div className="detail-row">
                          <span className="label"><MapPin className="w-4 h-4 text-amber-400" /> Location</span>
                          <span className="value">{job.address}</span>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="empty-state">
                    <XOctagon className="w-10 h-10 text-slate-600 mb-2" />
                    <p>No cancelled jobs.</p>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'services' && (
              <div className="profile-tab-content">
                <div className="card-box">
                  <div className="card-box-header">
                    <Wrench className="w-5 h-5 text-amber-400 shrink-0" />
                    <h3>My Service Qualifications</h3>
                  </div>
                  <p className="sub-text">Select services you are skilled to provide to nearby customers.</p>
                  <div className="skills-selection-grid">
                    {allServices.map(service => (
                      <label key={service.id} className={`skill-chip ${selectedSkills.includes(service.id) ? 'selected' : ''}`}>
                        <input type="checkbox" checked={selectedSkills.includes(service.id)} onChange={() => toggleSkill(service.id)} />
                        <div className="skill-icon">
                          {service.name === "Plumbing" && "🚰"}
                          {service.name === "AC Repair" && "❄️"}
                          {service.name === "Deep Cleaning" && "🧹"}
                          {service.name === "Electrician" && "⚡"}
                          {service.name === "Carpenter" && "🪚"}
                          {service.name === "Painting" && "🎨"}
                          {service.name === "Installation Services" && "📺"}
                          {service.name === "Mechanic" && "🔧"}
                          {service.name === "Computer and IT Support" && "💻"}
                          {service.name === "Gardening" && "🌿"}
                        </div>
                        <p>{service.name}</p>
                        <small>Tap to Select</small>
                      </label>
                    ))}
                  </div>
                  <button onClick={handleUpdateSkills} className="save-skills-btn">
                    Save Qualification Services
                  </button>
                </div>

                <div className="card-box subscription-box">
                  <div className="card-box-header" style={{ marginBottom: '8px' }}>
                    <Zap className="w-6 h-6 text-amber-400 shrink-0" />
                    <h3 style={{ fontSize: '28px', fontWeight: '800', color: '#14532d' }}>Partner Pass Subscription</h3>
                  </div>
                  <p className="sub-text" style={{ marginBottom: '24px' }}>Choose a duration to unlock incoming customer service requests in your area.</p>

                  <div className="skills-selection-grid">
                    {[
                      { id: '1_month', title: '1 Month', price: '₹299' },
                      { id: '3_months', title: '3 Months', price: '₹799' },
                      { id: '6_months', title: '6 Months', price: '₹1499' },
                      { id: '1_year', title: '1 Year', price: '₹3499' }
                    ].map(plan => (
                      <label 
                        key={plan.id} 
                        className={`skill-chip ${selectedPlan === plan.id ? 'selected' : ''}`}
                        style={{ minHeight: '180px', padding: '20px' }}
                      >
                        <input 
                          type="radio" 
                          name="subscription_plan" 
                          checked={selectedPlan === plan.id} 
                          onChange={() => setSelectedPlan(plan.id)} 
                        />
                        <p style={{ margin: '0 0 12px 0', color: '#64748b' }}>{plan.title}</p>
                        <div style={{ fontSize: '38px', fontWeight: '900', color: '#10b981', marginBottom: '8px' }}>
                          {plan.price}
                        </div>
                        <small>Tap to Select</small>
                      </label>
                    ))}
                  </div>

                  <button onClick={handlePaySubscription} className="subscription-btn" style={{ marginTop: '35px' }}>
                    {workerStats.isExpired ? "Pay & Activate Plan" : "Extend Subscription"}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* --- NEW REVIEWS POPUP MODAL --- */}
      {showReviewsModal && (
        <div className="modal-backdrop" onClick={() => setShowReviewsModal(false)}>
          <div className="quote-modal-card" onClick={e => e.stopPropagation()} style={{ maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-top">
              <h3>Customer Reviews</h3>
              <button onClick={() => setShowReviewsModal(false)} className="close-btn">
                <XCircle className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            
            <div style={{ overflowY: 'auto', paddingRight: '5px', flex: 1 }}>
              {reviewsList.length > 0 ? (
                reviewsList.map(review => (
                  <div key={review.id} style={{ padding: '18px', border: '1px solid #d8eee4', borderRadius: '18px', marginBottom: '16px', background: '#f8fffc' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <strong style={{ color: '#14532d', fontSize: '16px' }}>{review.customer_name}</strong>
                      <span style={{ color: '#f59e0b', fontWeight: '800', backgroundColor: '#fffbeb', padding: '4px 10px', borderRadius: '12px' }}>
                        ⭐ {review.rating}/5
                      </span>
                    </div>
                    {review.comment && (
                      <p style={{ color: '#475569', fontSize: '15px', lineHeight: '1.6', margin: '10px 0 0' }}>
                        "{review.comment}"
                      </p>
                    )}
                    <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '12px', fontWeight: '600' }}>
                      {new Date(review.created_at).toLocaleDateString()}
                    </div>
                  </div>
                ))
              ) : (
                <div className="empty-state" style={{ padding: '50px 20px' }}>
                  <Star className="w-12 h-12 text-slate-300 mb-3 mx-auto" />
                  <h4 style={{ fontSize: '20px', color: '#14532d', marginBottom: '8px' }}>No Reviews Yet</h4>
                  <p>Complete jobs to build your reputation!</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {quotingJob && (
        <div className="modal-backdrop" onClick={() => setQuotingJob(null)}>
          <div className="quote-modal-card" onClick={e => e.stopPropagation()}>
            <div className="modal-top">
              <h3>Submit On-Site Price Quote</h3>
              <button onClick={() => setQuotingJob(null)} className="close-btn">
                <XCircle className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleEvaluateQuote}>
              <div className="input-field">
                <label>Diagnosed Problem Description</label>
                <textarea 
                  value={quoteDescription} 
                  onChange={e => {
                    setQuoteDescription(e.target.value);
                    setGeminiEvaluation(null);
                  }} 
                  required 
                  rows="3"
                />
              </div>
              <div className="input-field">
                <label>Total Price (₹)</label>
                <input 
                  type="number" 
                  value={quotePrice} 
                  onChange={e => {
                    setQuotePrice(e.target.value);
                    setGeminiEvaluation(null);
                  }} 
                  required 
                  min="1"
                />
              </div>
              {geminiEvaluation && (
                <div className="ai-result-box">
                  <div className="ai-header">
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <span>Gemini AI Price Evaluation</span>
                  </div>
                  <p style={{ margin: '0 0 0.5rem 0', fontSize: '0.85rem' }}>
                    {geminiEvaluation.reasoning}
                  </p>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: '#d4af37', fontWeight: 600 }}>
                    Suggested Range: ₹{geminiEvaluation.suggested_min_price} - ₹{geminiEvaluation.suggested_max_price}
                  </p>
                </div>
              )}
              <div className="modal-footer-actions">
                <button type="button" onClick={() => setQuotingJob(null)} className="btn-cancel">
                  Cancel
                </button>
                {!geminiEvaluation ? (
                  <button type="submit" disabled={quoteLoading} className="btn-submit">
                    {quoteLoading ? "Validating with AI..." : "Evaluate Price with AI"}
                  </button>
                ) : (
                  <button 
                    type="button" 
                    onClick={handleConfirmSendQuote} 
                    disabled={quoteLoading} 
                    className="btn-submit"
                    style={{ backgroundColor: '#10b981', color: '#000' }}
                  >
                    {quoteLoading ? "Sending..." : "Confirm & Send Quote to Customer"}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default WorkerDashboard;