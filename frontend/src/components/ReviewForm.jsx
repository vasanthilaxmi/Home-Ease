import React, { useState } from 'react';
import api from '../api'; // Your configured Axios instance

const ReviewForm = ({ job, onReviewSubmitted }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // STRICT CONSTRAINT: Only allow reviews if completed or cancelled
  const canReview = job.status === 'completed' || job.status === 'cancelled';

  if (!canReview) {
    return (
      <p className="text-gray-500 text-sm">
        Review available after job completion.
      </p>
    );
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (rating === 0) {
      setError('Please select a star rating.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      // POST to the backend endpoint you already built
      await api.post(`/jobs/${job.id}/review`, {
        rating: rating,
        comment: comment
      });
      
      setIsOpen(false);
      if (onReviewSubmitted) onReviewSubmitted(); // Refresh job list if needed
      alert('Thank you for your review!');
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to submit review.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) {
    return (
      <button 
        onClick={() => setIsOpen(true)}
        style={{ background: 'var(--accent)', color: 'white', padding: '8px 16px', borderRadius: '4px', border: 'none', cursor: 'pointer' }}
      >
        Leave a Review
      </button>
    );
  }

  return (
    <div style={{ border: '1px solid var(--border)', padding: '16px', borderRadius: '8px', marginTop: '10px' }}>
      <h4 style={{ margin: '0 0 10px 0' }}>Rate this Job</h4>
      
      {/* Interactive Star Rating */}
      <div style={{ display: 'flex', gap: '5px', marginBottom: '10px' }}>
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            style={{ 
              background: 'none', 
              border: 'none', 
              fontSize: '24px', 
              cursor: 'pointer',
              color: star <= (hover || rating) ? '#FFD700' : '#ccc' 
            }}
            onClick={() => setRating(star)}
            onMouseEnter={() => setHover(star)}
            onMouseLeave={() => setHover(rating)}
          >
            ★
          </button>
        ))}
      </div>

      <textarea
        placeholder="How was the service? (Optional)"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        style={{ width: '100%', minHeight: '60px', marginBottom: '10px', padding: '8px', borderRadius: '4px', border: '1px solid var(--border)' }}
      />
      
      {error && <p style={{ color: 'red', fontSize: '14px', margin: '0 0 10px 0' }}>{error}</p>}
      
      <div style={{ display: 'flex', gap: '10px' }}>
        <button 
          onClick={handleSubmit} 
          disabled={isSubmitting}
          style={{ background: 'var(--accent)', color: 'white', padding: '6px 12px', borderRadius: '4px', border: 'none', cursor: 'pointer' }}
        >
          {isSubmitting ? 'Submitting...' : 'Submit'}
        </button>
        <button 
          onClick={() => setIsOpen(false)}
          style={{ background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer' }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
};

export default ReviewForm;