import hashlib
import hmac
from fastapi import BackgroundTasks, FastAPI, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import update
import random
from datetime import datetime, timedelta, timezone
from sqlalchemy import or_
from database import get_db
import models
import schemas
import auth
import secrets
from uuid import UUID
from fastapi import File, Form, UploadFile
import magic
import shutil 
import os
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
import razorpay
from dotenv import load_dotenv 
from fastapi import Request
from typing import List
import asyncio
from fastapi import WebSocket, WebSocketDisconnect
from typing import Dict
from sqlalchemy import text
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from sqlalchemy.orm import selectinload
load_dotenv()
from services import evaluate_job_price_with_gemini
OTP_SECRET_KEY = os.getenv("OTP_SECRET_KEY")
RAZORPAY_KEY_ID = os.getenv("RAZORPAY_KEY_ID")
RAZORPAY_KEY_SECRET = os.getenv("RAZORPAY_KEY_SECRET")
RAZORPAY_WEBHOOK_SECRET = os.getenv("RAZORPAY_WEBHOOK_SECRET")
if not OTP_SECRET_KEY:
    raise RuntimeError("OTP_SECRET_KEY is not set")

if not RAZORPAY_WEBHOOK_SECRET:
    raise RuntimeError("RAZORPAY_WEBHOOK_SECRET is not set. Add it to your .env file.")
OTP_EXPIRY_MINUTES = 5
MAX_OTP_ATTEMPTS = 5
OTP_RESEND_COOLDOWN_SECONDS = 60
MAX_OTP_REQUESTS_PER_HOUR = 5
async def lock_otp_phone(
    db: AsyncSession,
    phone: str
):
    await db.execute(
        text("""
            SELECT pg_advisory_xact_lock(
                hashtextextended(:lock_key, 0)
            )
        """),
        {"lock_key": f"otp:{phone}"}
    )
razorpay_client = razorpay.Client(auth=(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET))
razorpay_client.set_app_details({"title": "Home Services API", "version": "1.0.0"})

app = FastAPI(title="Home Services API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

os.makedirs("uploads", exist_ok=True)
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")

# -------------------------------
# 1. AUTH & OTP
# -------------------------------
def hash_otp(phone: str, otp: str) -> str:

    message = f"{phone}:{otp}".encode()

    digest = hmac.new(
        OTP_SECRET_KEY.encode(),
        message,
        hashlib.sha256
    ).hexdigest()

    return digest



@app.post("/api/auth/send-otp")
async def send_otp(
    data: schemas.SendOTP,
    db: AsyncSession = Depends(get_db)
):
    # 1. Prevent concurrent operations for the same phone
    await lock_otp_phone(db, data.phone)

    # 2. Use consistent UTC timestamps
    now = datetime.now(timezone.utc).replace(tzinfo=None)

    # 3. Retrieve the latest OTP
    result = await db.execute(
        select(models.OTP)
        .where(models.OTP.phone == data.phone)
        .order_by(models.OTP.id.desc())
        .limit(1)
    )

    latest_otp = result.scalar_one_or_none()

    # 4. Check resend cooldown
    if latest_otp:
        elapsed = (
            now - latest_otp.created_at
        ).total_seconds()

        if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
            raise HTTPException(
                status_code=429,
                detail="Please wait before requesting another OTP"
            )

    # 5. Check hourly rate limit
    result = await db.execute(
        select(func.count(models.OTP.id))
        .where(
            models.OTP.phone == data.phone,
            models.OTP.created_at >= now - timedelta(hours=1)
        )
    )

    if result.scalar_one() >= MAX_OTP_REQUESTS_PER_HOUR:
        raise HTTPException(
            status_code=429,
            detail="Hourly OTP request limit exceeded"
        )

    # 6. Invalidate previous active OTPs
    await db.execute(
        update(models.OTP)
        .where(
            models.OTP.phone == data.phone,
            models.OTP.is_used.is_(False)
        )
        .values(is_used=True)
    )

    # 7. Generate a secure OTP
    otp_code = str(secrets.randbelow(900000) + 100000)

    # 8. Generate HMAC digest
    otp_digest = hash_otp(data.phone, otp_code)

    # 9. Create database record
    new_otp = models.OTP(
        phone=data.phone,
        otp=otp_digest,
        created_at=now,
        expires_at=now + timedelta(minutes=OTP_EXPIRY_MINUTES),
        is_used=False,
        attempts=0
    )

    db.add(new_otp)

    # 10. Save changes and release transaction lock
    await db.commit()

    # Development only
    print(f"OTP for {data.phone}: {otp_code}")

    return {"message": "OTP sent successfully"}



@app.post(
    "/api/auth/verify-otp",
    response_model=schemas.Token
)
async def verify_otp(
    data: schemas.VerifyOTP,
    db: AsyncSession = Depends(get_db)
):

    # 1. Prevent concurrent verification
    await lock_otp_phone(db, data.phone)

    # 2. Retrieve the latest active OTP
    result = await db.execute(
        select(models.OTP)
        .where(
            models.OTP.phone == data.phone,
            models.OTP.is_used.is_(False)
        )
        .order_by(models.OTP.id.desc())
        .limit(1)
        .with_for_update()
    )

    record = result.scalar_one_or_none()

    if not record:
        raise HTTPException(
            status_code=400,
            detail="Invalid or expired OTP"
        )

    now = datetime.now(timezone.utc).replace(tzinfo=None)

    # 3. Check expiration
    if now >= record.expires_at:
        record.is_used = True
        await db.commit()

        raise HTTPException(
            status_code=400,
            detail="OTP expired"
        )

    # 4. Check maximum attempts
    if record.attempts >= MAX_OTP_ATTEMPTS:
        record.is_used = True
        await db.commit()

        raise HTTPException(
            status_code=429,
            detail="Maximum OTP attempts exceeded"
        )

    # 5. Calculate digest of entered OTP
    entered_otp_digest = hash_otp(
        data.phone,
        data.otp
    )

    # 6. Verify the digest
    if not hmac.compare_digest(
        record.otp,
        entered_otp_digest
    ):
        record.attempts += 1

        if record.attempts >= MAX_OTP_ATTEMPTS:
            record.is_used = True
            await db.commit()

            raise HTTPException(
                status_code=429,
                detail="Maximum OTP attempts exceeded"
            )

        await db.commit()

        raise HTTPException(
            status_code=400,
            detail="Invalid OTP"
        )

    # 7. Consume the OTP
    record.is_used = True

    # 8. Retrieve the user
    user_result = await db.execute(
        select(models.User)
        .where(models.User.phone == data.phone)
    )

    user = user_result.scalars().first()

    # 9. Create user if this is their first login
    if not user:
        user = models.User(phone=data.phone)
        db.add(user)
        await db.flush()

    # 10. Prevent inactive users from logging in
    if not user.is_active:
        await db.commit()

        raise HTTPException(
            status_code=403,
            detail="Account deactivated"
        )

    # 11. Save OTP consumption and user details
    await db.commit()
    await db.refresh(user)

    profile_complete = bool(user.name)

    # 12. Generate access token
    access_token = auth.create_access_token(
        data={
            "sub": str(user.id),
            "role": user.role.value,
            "phone": user.phone
        }
    )

    return {
        "access_token": access_token,
        "token_type": "bearer",
        "is_profile_complete": profile_complete
    }
# -------------------------------
# 2. USER PROFILE & LOCATIONS
# -------------------------------
@app.put("/api/users/profile", response_model=schemas.UserResponse)
async def update_profile(
    profile_data: schemas.ProfileUpdate, 
    current_user: models.User = Depends(auth.get_current_user), 
    db: AsyncSession = Depends(get_db)
):
    current_user.name = profile_data.name
    current_user.email = profile_data.email
    current_user.role = profile_data.role

    if profile_data.role in [models.UserRole.worker, models.UserRole.both]:
        profile_check = await db.execute(
            select(models.WorkerProfile).where(models.WorkerProfile.user_id == current_user.id)
        )
        if not profile_check.scalars().first():
            new_profile = models.WorkerProfile(user_id=current_user.id)
            db.add(new_profile)

    await db.commit()
    await db.refresh(current_user)
    return current_user

@app.post("/api/users/locations", response_model=schemas.LocationResponse)
async def add_location(
    location_data: schemas.LocationCreate,
    current_user: models.User = Depends(auth.get_current_user),
    db: AsyncSession = Depends(get_db)
):
    new_location = models.Location(
        user_id=current_user.id,
        label=location_data.label,
        address=location_data.address,
        latitude=location_data.latitude,
        longitude=location_data.longitude,
        is_default=location_data.is_default
    )
    db.add(new_location)
    await db.commit()
    await db.refresh(new_location)
    return new_location

@app.get("/api/users/locations", response_model=List[schemas.LocationResponse])
async def get_my_locations(
    current_user: models.User = Depends(auth.get_current_user),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(models.Location).where(models.Location.user_id == current_user.id)
    )
    return result.scalars().all()

# -------------------------------
# 3. SERVICES
# -------------------------------
@app.get("/api/services", response_model=List[schemas.ServiceResponse])
async def get_all_services(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(models.Service))
    return result.scalars().all()

@app.put("/api/workers/services")
async def update_worker_services(
    service_data: schemas.WorkerServiceUpdate,
    current_user: models.User = Depends(auth.get_current_user),
    db: AsyncSession = Depends(get_db)
):
    if current_user.role == models.UserRole.customer:
        raise HTTPException(status_code=403, detail="Customers cannot provide services")

    await db.execute(
        models.WorkerService.__table__.delete().where(
            models.WorkerService.worker_id == current_user.id
        )
    )

    new_services = [
        models.WorkerService(worker_id=current_user.id, service_id=s_id) 
        for s_id in service_data.service_ids
    ]
    
    db.add_all(new_services)
    await db.commit()
    
    return {"message": "Worker services updated successfully"}

@app.get("/api/workers/services", tags=["Workers"])
async def get_worker_services(
    current_user: models.User = Depends(auth.get_current_user),
    db: AsyncSession = Depends(get_db)
):
    if current_user.role == models.UserRole.customer:
        raise HTTPException(status_code=403, detail="Customers do not provide services")

    result = await db.execute(
        select(models.WorkerService.service_id)
        .where(models.WorkerService.worker_id == current_user.id)
    )
    
    return result.scalars().all()

# -------------------------------
# 4. JOBS
# -------------------------------
EARTH_RADIUS_KM = 6371.0 
MAX_SEARCH_RADIUS_KM = 10.0 

@app.post("/api/jobs", response_model=schemas.JobResponse)
async def create_job(
    job_data: schemas.JobCreate,
    db: AsyncSession = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user)
):
    loc_result = await db.execute(
        select(models.Location).where(
            models.Location.id == job_data.location_id,
            models.Location.user_id == current_user.id
        )
    )
    customer_loc = loc_result.scalar_one_or_none()
    
    if not customer_loc:
        raise HTTPException(status_code=400, detail="Invalid location selected.")

    new_job = models.Job(
        customer_id=current_user.id,
        service_id=job_data.service_id,
        description=job_data.description,         
        scheduled_time=job_data.scheduled_time.replace(tzinfo=None) if job_data.scheduled_time else None,  
        location_id=customer_loc.id,
        address=customer_loc.address,             
        latitude=customer_loc.latitude,           
        longitude=customer_loc.longitude,         
        status=models.JobStatus.requested,
        is_convenience_fee_paid=False,  
        
        # UPDATED: Changed the booking convenience fee to 300.0
        convenience_fee=300.0
    )
    
    db.add(new_job)
    await db.commit()
    await db.refresh(new_job)
    new_job.images = []
    return new_job

@app.get("/api/jobs", response_model=List[schemas.JobResponse])
async def get_my_jobs(
    current_user: models.User = Depends(auth.get_current_user),
    db: AsyncSession = Depends(get_db)
):
    if current_user.role == models.UserRole.customer:
        query = select(models.Job).where(models.Job.customer_id == current_user.id)
    else:
        query = select(models.Job).options(selectinload(models.Job.customer)).where(models.Job.worker_id == current_user.id)
        
    result = await db.execute(query)
    jobs = result.scalars().all()

    for job in jobs:
        if job.customer:
            job.customer_name = job.customer.name or "Customer"
            job.customer_phone = job.customer.phone

    return jobs

@app.get("/api/jobs/available", response_model=List[schemas.JobResponse])
async def get_available_jobs(
    current_user: models.User = Depends(auth.get_current_user),
    db: AsyncSession = Depends(get_db)
):
    if current_user.role == models.UserRole.customer:
        raise HTTPException(status_code=403, detail="Customers cannot view available jobs pool")

    profile_check = await db.execute(
        select(models.WorkerProfile).where(models.WorkerProfile.user_id == current_user.id)
    )
    worker_profile = profile_check.scalars().first()
    now = datetime.now(timezone.utc).replace(tzinfo=None)

    if not worker_profile or not worker_profile.subscription_expires_at or worker_profile.subscription_expires_at < now:
        return []

    if worker_profile.is_busy:
        return []

    worker_services_res = await db.execute(
        select(models.WorkerService.service_id).where(models.WorkerService.worker_id == current_user.id)
    )
    offered_service_ids = worker_services_res.scalars().all()
    if not offered_service_ids:
        return []

    query = select(models.Job).where(
        models.Job.status == models.JobStatus.requested,
        models.Job.worker_id.is_(None),
        models.Job.service_id.in_(offered_service_ids)
    )
    result = await db.execute(query)
    return result.scalars().all()

@app.patch("/api/jobs/{job_id}/status", response_model=schemas.JobResponse)
async def update_job_status(
    job_id: UUID,
    status_data: schemas.JobStatusUpdate,
    current_user: models.User = Depends(auth.get_current_user),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(select(models.Job).where(models.Job.id == job_id))
    job = result.scalar_one_or_none()
    
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    current_status = str(job.status.value if hasattr(job.status, 'value') else job.status)
    new_status = str(status_data.status.value if hasattr(status_data.status, 'value') else status_data.status)

    if current_user.role == models.UserRole.customer:
        if new_status == "cancelled":
            if current_status not in ["requested", "assigned", "in_progress"]:
                raise HTTPException(status_code=403, detail="Cannot cancel job at this stage.")
            
            if current_status == "in_progress" and getattr(job, "is_quote_accepted", False):
                 raise HTTPException(status_code=403, detail="Cannot cancel the job after you have accepted the final quote.")

            if job.created_at and (datetime.utcnow() - job.created_at > timedelta(hours=48)):
                raise HTTPException(status_code=403, detail="Cannot manually cancel the job after 48 hours.")

            if job.worker_id:
                worker_profile_query = await db.execute(
                    select(models.WorkerProfile).where(models.WorkerProfile.user_id == job.worker_id)
                )
                worker = worker_profile_query.scalars().first()
                if worker:
                    worker.is_busy = False

            job.status = status_data.status
            await db.commit()
            await db.refresh(job)
            return job
        else:
            raise HTTPException(status_code=403, detail="Customers can only cancel jobs.")

    if new_status == "assigned" and current_status == "requested":
        profile_check = await db.execute(
            select(models.WorkerProfile).where(models.WorkerProfile.user_id == current_user.id)
        )
        worker_profile = profile_check.scalars().first()
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        
        if not worker_profile or not worker_profile.subscription_expires_at or worker_profile.subscription_expires_at < now:
            raise HTTPException(status_code=403, detail="Active subscription required to accept jobs. Please renew.")
        
        if worker_profile.is_busy:
            raise HTTPException(status_code=400, detail="You already have an active job in progress.")

        service_check = await db.execute(
            select(models.WorkerService).where(
                models.WorkerService.worker_id == current_user.id,
                models.WorkerService.service_id == job.service_id
            )
        )
        if not service_check.scalar_one_or_none():
            raise HTTPException(status_code=403, detail="You do not offer the required service to accept this job.")
        
        job.worker_id = current_user.id
        worker_profile.is_busy = True 

    valid_transitions = {
        "requested": ["assigned", "cancelled"],
        "assigned": ["in_progress", "cancelled"],
        "in_progress": ["completed"],
        "completed": [], 
        "cancelled": []  
    }
    
    if new_status not in valid_transitions.get(current_status, []):
        raise HTTPException(status_code=400, detail=f"Invalid action: Cannot change job from {current_status} to {new_status}")

    if job.worker_id and job.worker_id != current_user.id:
        raise HTTPException(status_code=403, detail="You are not assigned to this job")

    job.status = status_data.status

    if new_status in ["completed", "cancelled"]:
        profile_check = await db.execute(
            select(models.WorkerProfile).where(models.WorkerProfile.user_id == current_user.id)
        )
        worker_profile = profile_check.scalars().first()
        if worker_profile:
            worker_profile.is_busy = False

    await db.commit()
    await db.refresh(job)
    
    return job

# -------------------------------
# 5. IMAGES & DISPUTES
# -------------------------------
@app.post("/api/jobs/{job_id}/images", response_model=schemas.JobImageResponse, tags=["Jobs"])
async def upload_job_image(
    job_id: UUID,
    file: UploadFile = File(...),
    image_type: schemas.ImageTypeEnum = Form(...),
    db: AsyncSession = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user)
):
    result = await db.execute(select(models.Job).where(models.Job.id == job_id))
    job = result.scalars().first()
    
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    if current_user.id not in [job.customer_id, job.worker_id]:
        raise HTTPException(status_code=403, detail="You are not authorized to upload images for this job.")

    if current_user.id == job.customer_id:
        uploader_type = models.UploaderType.customer
    else:
        uploader_type = models.UploaderType.worker

    file_bytes = await file.read(2048)
    mime_type = magic.from_buffer(file_bytes, mime=True)
    
    if not mime_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Invalid file type. Only real images are allowed.")
    
    await file.seek(0) 

    os.makedirs("uploads", exist_ok=True)
    file_location = f"uploads/{job_id}_{file.filename}"
    
    with open(file_location, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    new_image = models.JobImage(
        job_id=job.id,
        image_url=file_location, 
        uploaded_by=uploader_type,
        type=models.ImageType(image_type.value) 
    )
    
    db.add(new_image)
    await db.commit()
    await db.refresh(new_image)
    
    return new_image

@app.post("/api/jobs/{job_id}/disputes", response_model=schemas.DisputeResponse, tags=["Jobs"])
async def create_dispute(
    job_id: UUID,
    dispute_data: schemas.DisputeCreate,
    db: AsyncSession = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user)
):
    result = await db.execute(select(models.Job).where(models.Job.id == job_id))
    job = result.scalars().first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    new_dispute = models.Dispute(
        job_id=job.id,
        raised_by=current_user.id,
        reason=dispute_data.reason,
        description=dispute_data.description,
        status=models.DisputeStatus.open
    )
    
    db.add(new_dispute)
    await db.commit()
    await db.refresh(new_dispute)
    
    return new_dispute

# -------------------------------
# 6. WEBSOCKET DISPATCHER
# -------------------------------
class ConnectionManager:
    def __init__(self):
        self.active_workers: dict[str, WebSocket] = {}

    async def connect(self, websocket: WebSocket, worker_id: str):
        await websocket.accept()
        self.active_workers[worker_id] = websocket

    def disconnect(self, worker_id: str):
        if worker_id in self.active_workers:
            del self.active_workers[worker_id]

    async def send_job_alert(self, worker_id: str, job_data: dict):
        if worker_id in self.active_workers:
            try:
                await self.active_workers[worker_id].send_json(job_data)
            except Exception:
                self.disconnect(worker_id)

ws_manager = ConnectionManager()

@app.websocket("/ws/workers/{worker_id}")
async def worker_websocket_endpoint(websocket: WebSocket, worker_id: str, db: AsyncSession = Depends(get_db)):
    await ws_manager.connect(websocket, worker_id)
    
    try:
        result = await db.execute(select(models.WorkerProfile).where(models.WorkerProfile.user_id == UUID(worker_id)))
        profile = result.scalars().first()
        if profile:
            profile.is_online = True
            await db.commit()
    except Exception as e:
        print(f"Error marking worker online: {e}")

    try:
        while True:
            await websocket.receive_json()
            
    except WebSocketDisconnect:
        ws_manager.disconnect(worker_id)
        
    try:
        result = await db.execute(select(models.WorkerProfile).where(models.WorkerProfile.user_id == UUID(worker_id)))
        profile = result.scalars().first()
        if profile:
            profile.is_online = False
            await db.commit()
    except Exception as e:
        print(f"Error marking worker offline: {e}")

# -------------------------------
# 7. SUBSCRIPTIONS & PAYMENTS
# -------------------------------
@app.post("/api/workers/subscribe", response_model=schemas.SubscriptionOrderResponse, tags=["Workers"])
async def subscribe_worker(
    sub_data: schemas.SubscriptionCreate,
    current_user: models.User = Depends(auth.get_current_user),
    db: AsyncSession = Depends(get_db)
):
    if current_user.role == models.UserRole.customer:
        raise HTTPException(status_code=403, detail="Customers do not need subscriptions.")
        
    result = await db.execute(select(models.WorkerProfile).where(models.WorkerProfile.user_id == current_user.id))
    profile = result.scalars().first()
    
    if not profile:
        raise HTTPException(status_code=404, detail="Worker profile not found.")
        
    plan_prices = {
        "1_month": 299.0,
        "3_months": 799.0,
        "6_months": 1499.0,
        "1_year": 3499.0
    }
    
    subscription_amount_inr = plan_prices.get(sub_data.plan.value, 299.0)
    amount_in_paise = int(subscription_amount_inr * 100)

    order_data = {
        "amount": amount_in_paise, 
        "currency": "INR",
        "receipt": f"sub_{str(current_user.id).replace('-', '')[:10]}",
        "notes": {
            "type": "subscription",
            "worker_id": str(current_user.id),
            "plan": sub_data.plan.value
        }
    }
    
    try:
        order = razorpay_client.order.create(data=order_data)
        return {
            "order_id": order["id"], 
            "amount": subscription_amount_inr, 
            "currency": "INR",
            "message": "Subscription order created successfully."
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Razorpay error: {str(e)}")

@app.patch("/api/jobs/{job_id}/quote", response_model=schemas.JobResponse, tags=["Jobs"])
async def update_job_quote(
    job_id: UUID,
    quote_data: schemas.WorkerQuoteUpdate,
    current_user: models.User = Depends(auth.get_current_user),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(select(models.Job).where(models.Job.id == job_id))
    job = result.scalars().first()
    
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
        
    if current_user.id != job.worker_id:
        raise HTTPException(status_code=403, detail="Only the assigned worker can quote this job.")
        
    job.worker_quote = quote_data.worker_quote
    job.final_price = quote_data.worker_quote
    await db.commit()
    await db.refresh(job)
    
    return job

@app.patch("/api/jobs/{job_id}/accept-quote", response_model=schemas.JobResponse, tags=["Jobs"])
async def accept_job_quote(
    job_id: UUID,
    current_user: models.User = Depends(auth.get_current_user),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(select(models.Job).where(models.Job.id == job_id))
    job = result.scalar_one_or_none()
    
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
        
    if job.customer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the customer who booked the job can accept the quote.")
        
    if not job.worker_quote:
        raise HTTPException(status_code=400, detail="The worker has not submitted a quote yet.")
        
    job.is_quote_accepted = True
    await db.commit()
    await db.refresh(job)
    
    return job

@app.post("/api/payments/create-convenience-order/{job_id}", tags=["Payments"])
async def create_convenience_fee_order(
    job_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user)
):
    result = await db.execute(select(models.Job).where(models.Job.id == job_id))
    job = result.scalars().first()
    
    if not job or job.customer_id != current_user.id:
        raise HTTPException(status_code=404, detail="Job not found")

    # UPDATED: Changed the booking amount sent to Razorpay to 30000 paise (₹300)
    order_data = {
        "amount": 30000, 
        "currency": "INR",
        "receipt": f"fee_{str(job.id).replace('-', '')}",
        "notes": {
            "type": "convenience_fee",
            "job_id": str(job.id)
        }
    }
    
    try:
        order = razorpay_client.order.create(data=order_data)
        return {"order_id": order["id"], "amount": 300.0, "currency": "INR"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Razorpay error: {str(e)}")

@app.post("/api/payments/generate-qr/{job_id}", tags=["Payments"])
async def generate_on_site_qr(
    job_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user)
):
    result = await db.execute(select(models.Job).where(models.Job.id == job_id))
    job = result.scalars().first()
    
    if not job or job.worker_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the assigned worker can generate the payment link.")
        
    if not job.final_price or job.final_price <= 0:
        raise HTTPException(status_code=400, detail="Worker quote is not set yet.")

    amount_in_paise = int(job.final_price * 100)

    payment_link_payload = {
        "amount": amount_in_paise,
        "currency": "INR",
        "accept_partial": False,
        "description": f"Payment for Job {job.id}",
        "notes": {
            "type": "final_job_payment",
            "job_id": str(job.id)
        }
    }

    try:
        payment_link = razorpay_client.payment_link.create(payment_link_payload)
        return {
            "payment_link_id": payment_link["id"],
            "url": payment_link["short_url"],
            "amount": job.final_price
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Payment link generation failed: {str(e)}")

@app.get("/api/payments/check-status/{job_id}", tags=["Payments"])
async def check_payment_status(
    job_id: UUID, 
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(select(models.Job).where(models.Job.id == job_id))
    job = result.scalars().first()
    
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
        
    return {"is_completed": job.status == models.JobStatus.completed}


@app.post("/api/payments/webhook", tags=["Payments"])
async def razorpay_webhook(
    request: Request,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db)
):
    raw_body = await request.body()
    received_signature = request.headers.get("x-razorpay-signature")

    if not received_signature:
        raise HTTPException(status_code=403, detail="Missing Razorpay signature")

    expected_signature = hmac.new(
        RAZORPAY_WEBHOOK_SECRET.encode("utf-8"),
        raw_body,
        hashlib.sha256
    ).hexdigest()

    if not hmac.compare_digest(received_signature, expected_signature):
        raise HTTPException(status_code=403, detail="Invalid Razorpay signature")

    payload = await request.json()
    event = payload.get("event")

    if event in ["payment.captured", "qrcode.crediting"]:
        payment_entity = payload.get("payload", {}).get("payment", {}).get("entity", {})
        notes = payment_entity.get("notes", {})
        payment_type = notes.get("type")

        if payment_type == "convenience_fee":
            job_id = notes.get("job_id")
            result = await db.execute(select(models.Job).where(models.Job.id == UUID(job_id)))
            job = result.scalars().first()

            if job and not job.is_convenience_fee_paid:
                job.is_convenience_fee_paid = True
                job.status = models.JobStatus.requested
                await db.commit()

        elif payment_type == "final_job_payment":
            job_id = notes.get("job_id")
            result = await db.execute(select(models.Job).where(models.Job.id == UUID(job_id)))
            job = result.scalars().first()

            if job:
                job.status = models.JobStatus.completed
                if job.worker_id:
                    w_res = await db.execute(select(models.WorkerProfile).where(models.WorkerProfile.user_id == job.worker_id))
                    worker = w_res.scalars().first()
                    if worker:
                        worker.is_busy = False
                await db.commit()

        elif payment_type == "subscription":
            worker_id_str = notes.get("worker_id")
            plan_str = notes.get("plan", "1_month")

            plan_days = {
                "1_month": 30,
                "3_months": 90,
                "6_months": 180,
                "1_year": 365
            }
            days_to_add = plan_days.get(plan_str, 30)

            if worker_id_str:
                result = await db.execute(select(models.WorkerProfile).where(models.WorkerProfile.user_id == UUID(worker_id_str)))
                profile = result.scalars().first()
                if profile:
                    now = datetime.now(timezone.utc).replace(tzinfo=None)
                    if profile.subscription_expires_at and profile.subscription_expires_at > now:
                        profile.subscription_expires_at += timedelta(days=days_to_add)
                    else:
                        profile.subscription_expires_at = now + timedelta(days=days_to_add)
                    await db.commit()

    return {"status": "ok"}

@app.post("/api/jobs/estimate-price", response_model=schemas.PriceEvaluationResponse, tags=["AI Pricing"])
async def estimate_job_price(
    service_id: int = Form(...),
    description: str = Form(...),
    worker_quote: float = Form(...), 
    file: UploadFile = File(None),
    db: AsyncSession = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user)
):
    service_result = await db.execute(select(models.Service).where(models.Service.id == service_id))
    service = service_result.scalars().first()
    if not service:
        raise HTTPException(status_code=404, detail="Service not found")

    image_bytes = None
    if file:
        image_bytes = await file.read()

    try:
        evaluation = await evaluate_job_price_with_gemini(
            service_name=service.name,
            description=description,
            worker_quoted_price=worker_quote, 
            image_bytes=image_bytes
        )
        return evaluation
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AI pricing evaluation failed: {str(e)}")

# -------------------------------
# 8. REVIEWS & RATINGS
# -------------------------------
@app.post("/api/jobs/{job_id}/review", response_model=schemas.ReviewResponse, tags=["Reviews"])
async def create_review(
    job_id: UUID, 
    review_data: schemas.ReviewCreate, 
    db: AsyncSession = Depends(get_db), 
    current_user: models.User = Depends(auth.get_current_user)
):
    result = await db.execute(select(models.Job).where(models.Job.id == job_id))
    job = result.scalars().first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
        
    if job.customer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the customer who booked this job can review it.")
        
    current_status = job.status.value if hasattr(job.status, "value") else job.status
    if current_status != "completed":
        raise HTTPException(status_code=400, detail="You can only review completed jobs.")

    new_review = models.Review(
        job_id=job.id,
        customer_id=current_user.id,
        worker_id=job.worker_id,
        rating=review_data.rating,
        comment=review_data.comment
    )
    db.add(new_review)
    try:
        await db.commit()
        await db.refresh(new_review)
        return new_review
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=400, detail="This job has already been reviewed.")

@app.get("/api/workers/{worker_id}/reviews", tags=["Reviews"])
async def get_worker_reviews(worker_id: UUID, db: AsyncSession = Depends(get_db)):
    query = (
        select(models.Review, models.User)
        .join(models.User, models.Review.customer_id == models.User.id)
        .where(models.Review.worker_id == worker_id)
    )
    result = await db.execute(query)
    rows = result.all()
    
    if not rows:
        return {"average_rating": 0, "total_reviews": 0, "reviews": []}
        
    formatted_reviews = []
    total_rating = 0
    for review, customer in rows:
        total_rating += review.rating
        customer_name = customer.name if customer.name else "Anonymous"
        first_name = customer_name.split()[0] 
        formatted_reviews.append({
            "id": review.id,
            "job_id": review.job_id,
            "customer_name": first_name, 
            "worker_id": review.worker_id,
            "rating": review.rating,
            "comment": review.comment,
            "created_at": review.created_at
        })
        
    avg_rating = total_rating / len(rows)
    return {
        "average_rating": round(avg_rating, 1),
        "total_reviews": len(rows),
        "reviews": formatted_reviews
    }

@app.get("/api/workers/profile", tags=["Workers"])
async def get_worker_profile(
    current_user: models.User = Depends(auth.get_current_user),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(models.WorkerProfile).where(models.WorkerProfile.user_id == current_user.id)
    )
    profile = result.scalars().first()
    if not profile:
        raise HTTPException(status_code=404, detail="Worker profile not found")
    return profile

@app.patch("/api/workers/status", tags=["Workers"])
async def update_worker_status(
    status_data: schemas.WorkerStatusUpdate,
    current_user: models.User = Depends(auth.get_current_user),
    db: AsyncSession = Depends(get_db)
):
    if current_user.role == models.UserRole.customer:
        raise HTTPException(status_code=403, detail="Customers cannot change this status.")

    result = await db.execute(select(models.WorkerProfile).where(models.WorkerProfile.user_id == current_user.id))
    profile = result.scalars().first()
    
    if not profile:
        raise HTTPException(status_code=404, detail="Worker profile not found.")

    profile.is_online = status_data.is_online
    await db.commit()
    
    return {"message": "Status updated successfully", "is_online": profile.is_online}