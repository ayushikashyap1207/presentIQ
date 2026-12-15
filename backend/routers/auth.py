from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database.connection import get_db
from repositories.user import UserRepository
from schemas.auth import LoginRequest, SignupRequest, TokenResponse, UserCreate, UserSchema
from utils.auth import create_access_token, get_password_hash, verify_password

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


@router.post("/signup", response_model=TokenResponse, status_code=201)
def signup(payload: SignupRequest, db: Session = Depends(get_db)):
    existing = UserRepository.get_by_email(db, payload.email)
    if existing:
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    user_in = UserCreate(email=payload.email, full_name=payload.full_name, password=payload.password)
    user = UserRepository.create(db, user_in, get_password_hash(payload.password))
    token = create_access_token({"sub": user.email})
    return TokenResponse(access_token=token, user=UserSchema.model_validate(user))


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = UserRepository.get_by_email(db, payload.email)
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    token = create_access_token({"sub": user.email})
    return TokenResponse(access_token=token, user=UserSchema.model_validate(user))


@router.post("/logout", status_code=204)
def logout():
    # Stateless JWT: the client drops its token.
    return None
