"""Password hashing, sessions and reversible encryption for approved integration credentials."""
import base64
import hashlib
import hmac
import os
import secrets
from cryptography.fernet import Fernet
from app.config import load_local_env
load_local_env()
from fastapi import HTTPException

APP_SECRET = os.getenv("APP_SECRET", "")
if not APP_SECRET or APP_SECRET == "REPLACE_ME_WITH_A_RANDOM_48_CHARACTER_SECRET":
    # Only an ephemeral development key: sessions/tokens become invalid when app restarts.
    APP_SECRET = secrets.token_urlsafe(48)

def hash_password(password: str) -> str:
    if not 10 <= len(password) <= 128:
        raise HTTPException(400, "Password must be 10–128 characters")
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 500_000)
    return "pbkdf2_sha256$500000$" + salt.hex() + "$" + digest.hex()

def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, iterations, salt, digest = stored.split("$")
        if scheme != "pbkdf2_sha256": return False
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(iterations))
        return hmac.compare_digest(actual, bytes.fromhex(digest))
    except (ValueError, TypeError):
        return False

def random_token():
    return secrets.token_urlsafe(32)

def hash_token(token):
    return hashlib.sha256(token.encode()).hexdigest()

def cipher():
    key = base64.urlsafe_b64encode(hashlib.sha256(APP_SECRET.encode()).digest())
    return Fernet(key)

def encrypt(s):
    return cipher().encrypt(s.encode()).decode()

def decrypt(s):
    return cipher().decrypt(s.encode()).decode()
