# Account recovery spec — drafted by the assistant

Users request a reset link by entering their email address.
Reset links expire after 30 minutes.
Each reset link can be used once.
After 5 failed login attempts the account is locked for 15 minutes.
New passwords must be at least 12 characters and include a digit.
Users are notified by email when their password changes.
All active sessions are signed out after a password reset.
Support staff cannot view user passwords.
If the email address is not registered, the page still says a link was sent.
