import React, { useState } from 'react';
import api from '../api';
import { Camera, Check, Lock, Upload, AlertCircle } from 'lucide-react';
import './ImageUploader.css';

function ImageUploader({ jobId, existingImages = [], onUploadSuccess }) {
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const beforeImage = existingImages.find(img => img.type === 'before');
  const afterImage = existingImages.find(img => img.type === 'after');

  const handleFileChange = async (e, imageType) => {
    const file = e.target.files[0];
    if (!file) return;

    if (imageType === 'after' && !beforeImage) {
      setErrorMsg("Please upload a 'BEFORE' photo first.");
      return;
    }

    setErrorMsg('');
    setUploading(true);

    const formData = new FormData();
    formData.append('file', file);
    formData.append('image_type', imageType);

    try {
      await api.post(`/jobs/${jobId}/images`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (onUploadSuccess) onUploadSuccess();
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || "Image upload failed.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="job-proof-section">
      <div className="proof-header">
        <h4 className="proof-title">
          <Camera size={18} style={{ color: '#10b981' }} />
          Job Proof Verification Photos
        </h4>
        <span className="workflow-subtitle">Sequential Workflow</span>
      </div>

      {errorMsg && (
        <div className="proof-error">
          <AlertCircle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 2 Large Frames Side-by-Side */}
      <div className="proof-frames-grid">
        {/* BEFORE FRAME */}
        <div className={`photo-frame ${beforeImage ? 'has-image' : 'clickable'}`}>
          {beforeImage ? (
            <img 
              src={`http://localhost:8001/${beforeImage.image_url}`}
              alt="Before Work" 
              className="uploaded-image-fill" 
            />
          ) : (
            <label className="upload-prompt">
              <Camera size={32} style={{ color: '#059669' }} />
              <span className="upload-text">{uploading ? 'Uploading...' : 'Upload Before Photo'}</span>
              <span className="upload-subtext">Click to select image</span>
              <input 
                type="file" 
                accept="image/*" 
                style={{ display: 'none' }}
                onChange={(e) => handleFileChange(e, 'before')} 
                disabled={uploading} 
              />
            </label>
          )}
        </div>

        {/* AFTER FRAME */}
        <div className={`photo-frame ${!beforeImage ? 'locked' : afterImage ? 'has-image' : 'clickable'}`}>
          {!beforeImage ? (
            <div className="upload-prompt locked-prompt">
              <Lock size={32} style={{ color: '#94a3b8' }} />
              <span className="locked-text">Locked</span>
              <span className="upload-subtext">Upload 'Before' photo first</span>
            </div>
          ) : afterImage ? (
            <img 
              src={`http://localhost:8001/${afterImage.image_url}`}
              alt="After Work" 
              className="uploaded-image-fill" 
            />
          ) : (
            <label className="upload-prompt">
              <Upload size={32} style={{ color: '#10b981' }} />
              <span className="upload-text" style={{ color: '#10b981' }}>
                {uploading ? 'Uploading...' : 'Upload After Photo'}
              </span>
              <span className="upload-subtext">Click to select image</span>
              <input 
                type="file" 
                accept="image/*" 
                style={{ display: 'none' }}
                onChange={(e) => handleFileChange(e, 'after')} 
                disabled={uploading} 
              />
            </label>
          )}
        </div>
      </div>

      {/* Status Checkmarks */}
      <div className="frame-indicators-row">
        <div className={`status-indicator ${beforeImage ? 'ready' : 'pending'}`}>
          <Check size={16} /> Before photo set
        </div>
        <div className={`status-indicator ${afterImage ? 'ready' : 'pending'}`}>
          <Check size={16} /> After photo set
        </div>
      </div>
    </div>
  );
}

export default ImageUploader;