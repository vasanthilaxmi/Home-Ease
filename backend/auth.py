import os
import jwt
from datetime import datetime, timedelta, timezone
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from database import get_db
import models
from uuid import UUID, uuid4
load_dotenv()

SECRET_KEY = os.getenv("JWT_SECRET_KEY")
if not SECRET_KEY:
    raise RuntimeError("JWT_SECRET_KEY is not set. Add it to your .env file.")

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 15
security = HTTPBearer(auto_error=False)

def create_access_token(data: dict) -> str:

    now = datetime.now(timezone.utc)

    payload = {
        "sub": str(UUID(str(data["sub"]))),
        "role": data["role"],
        "type": "access",
        "iat": now,
        "exp": now + timedelta(
            minutes=ACCESS_TOKEN_EXPIRE_MINUTES
        ),
        "jti": str(uuid4())
    }

    return jwt.encode(
        payload,
        SECRET_KEY,
        algorithm=ALGORITHM
    )
def decode_access_token(token: str) -> UUID:

    payload = jwt.decode(
        token,
        SECRET_KEY,
        algorithms=[ALGORITHM],
        options={
            "require": [
                "sub",
                "exp",
                "iat",
                "jti",
                "type"
            ]
        }
    )

    if payload["type"] != "access":
        raise jwt.InvalidTokenError(
            "Invalid token type"
        )

    return UUID(payload["sub"])
# This is the guard that protects endpoints. It checks the token and returns the user.

async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: AsyncSession = Depends(get_db)
) -> models.User:

    credentials_exception = HTTPException(
        status_code=401,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"}
    )

    # 1. Check whether credentials exist
    if credentials is None:
        raise credentials_exception

    if credentials.scheme.lower() != "bearer":
        raise credentials_exception

    # 2. Verify JWT
    try:
        user_id = decode_access_token(
            credentials.credentials
        )

    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=401,
            detail="Access token expired",
            headers={"WWW-Authenticate": "Bearer"}
        )

    except (jwt.PyJWTError, ValueError, TypeError):
        raise credentials_exception

    # 3. Retrieve authenticated user
    result = await db.execute(
        select(models.User)
        .where(models.User.id == user_id)
    )

    user = result.scalar_one_or_none()

    # 4. Check whether the user exists
    if user is None:
        raise credentials_exception

    # 5. Check account status
    if not user.is_active:
        raise HTTPException(
            status_code=403,
            detail="This account has been deactivated"
        )

    return user
