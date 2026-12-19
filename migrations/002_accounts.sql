-- Phase 2: email-confirmation expiry, pending email change, one-shot flash messages.
ALTER TABLE users ADD COLUMN verify_expires TEXT;
ALTER TABLE users ADD COLUMN pending_email TEXT COLLATE NOCASE;
ALTER TABLE sessions ADD COLUMN flash TEXT;
