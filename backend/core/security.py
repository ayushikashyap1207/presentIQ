"""Compatibility security helpers.

The canonical auth utilities live in `utils/auth.py` (JWT subject = user email,
bcrypt hashing without the passlib/bcrypt>=5 version check bug). These wrappers
keep the older `/api/v1/auth` router and training scripts working.
"""
from typing import Optional

from utils.auth import (
    create_access_token as _create_token,
    decode_access_token as _decode_email_token,
    get_password_hash as hash_password,
    verify_password,
)


def create_access_token(user_email: str) -> str:
    return _create_token({"sub": str(user_email)})


def decode_access_token(token: str) -> Optional[str]:
    payload = _decode_email_token(token)
    return payload.get("sub") if payload else None


__all__ = [
    "hash_password",
    "verify_password",
    "create_access_token",
    "decode_access_token",
]
