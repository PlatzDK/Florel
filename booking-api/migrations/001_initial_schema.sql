-- Bookings and transactional mail outbox for Skovkrogen 37.
--
-- Tokens are never stored in plain text: only SHA-256 hashes are kept so a
-- database leak or backup does not expose usable approve/reject links.

CREATE TABLE bookings (
    id                  uuid PRIMARY KEY,
    name                text        NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
    email               text        NOT NULL CHECK (char_length(email) BETWEEN 3 AND 200),
    phone               text        NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
    checkin             date        NOT NULL,
    checkout            date        NOT NULL,
    guests              smallint    NOT NULL CHECK (guests BETWEEN 1 AND 6),
    message             text        NOT NULL DEFAULT '' CHECK (char_length(message) <= 1000),
    status              text        NOT NULL DEFAULT 'pending'
                                    CHECK (status IN ('pending', 'approved', 'rejected')),
    approve_token_hash  bytea       UNIQUE,
    reject_token_hash   bytea       UNIQUE,
    token_expires_at    timestamptz NOT NULL,
    submitted_at        timestamptz NOT NULL,
    resolved_at         timestamptz,
    idempotency_key     text        UNIQUE CHECK (idempotency_key ~ '^[A-Za-z0-9_-]{16,128}$'),
    request_fingerprint bytea,
    CONSTRAINT bookings_checkout_after_checkin CHECK (checkout > checkin),
    CONSTRAINT bookings_resolved_matches_status CHECK ((status = 'pending') = (resolved_at IS NULL)),
    CONSTRAINT bookings_tokens_cleared_when_resolved
        CHECK (status = 'pending' OR (approve_token_hash IS NULL AND reject_token_hash IS NULL)),
    -- Defence in depth: two approved stays can never overlap. Stays are
    -- half-open [checkin, checkout), so back-to-back stays are allowed.
    CONSTRAINT bookings_no_overlapping_approved
        EXCLUDE USING gist (daterange(checkin, checkout, '[)') WITH &&) WHERE (status = 'approved')
);

CREATE INDEX bookings_status_idx ON bookings (status);
CREATE INDEX bookings_email_idx ON bookings (lower(email));

CREATE TABLE mail_outbox (
    id              bigserial   PRIMARY KEY,
    booking_id      uuid        NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
    kind            text        NOT NULL
                                CHECK (kind IN ('admin_notification', 'guest_approved', 'guest_rejected')),
    -- Stable RFC 5322 Message-ID reused on every retry so duplicates can be recognised.
    message_id      text        NOT NULL UNIQUE,
    status          text        NOT NULL DEFAULT 'queued'
                                CHECK (status IN ('queued', 'sending', 'sent', 'failed')),
    attempts        integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts    integer     NOT NULL CHECK (max_attempts >= 1),
    next_attempt_at timestamptz NOT NULL,
    locked_by       text,
    locked_until    timestamptz,
    last_error      text,
    -- Secrets needed only until the mail is accepted (the admin's action
    -- tokens). Cleared once the mail is sent or the booking is decided.
    payload         jsonb,
    created_at      timestamptz NOT NULL,
    updated_at      timestamptz NOT NULL,
    sent_at         timestamptz,
    UNIQUE (booking_id, kind),
    CONSTRAINT mail_outbox_lock_matches_status
        CHECK ((status = 'sending') = (locked_by IS NOT NULL AND locked_until IS NOT NULL))
);

CREATE INDEX mail_outbox_due_idx ON mail_outbox (next_attempt_at) WHERE status = 'queued';
CREATE INDEX mail_outbox_lease_idx ON mail_outbox (locked_until) WHERE status = 'sending';
