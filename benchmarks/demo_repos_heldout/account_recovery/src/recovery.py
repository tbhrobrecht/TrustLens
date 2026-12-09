"""Account recovery generated from docs/specification.md."""
from datetime import timedelta

LINK_TTL = timedelta(minutes=30)
MAX_FAILED_LOGINS = 5
LOCKOUT = timedelta(minutes=15)
MIN_PASSWORD_LENGTH = 12


def request_reset(email, users, mailer, tokens):
    user = users.get(email)
    if user:
        mailer.send(email, tokens.issue(user.id, ttl=LINK_TTL, single_use=True))
    return "If the address is registered, a link was sent."


def record_failed_login(user, now):
    user.failed += 1
    if user.failed >= MAX_FAILED_LOGINS:
        user.locked_until = now + LOCKOUT


def set_password(user, password, sessions, mailer):
    if len(password) < MIN_PASSWORD_LENGTH or not any(c.isdigit() for c in password):
        raise ValueError("Password too weak")
    user.password_hash = hash(password)
    sessions.revoke_all(user.id)
    mailer.send(user.email, "Your password was changed.")
