-- Booking workflow v3 (docs/adr/0001-bookingflow.md).
--
-- Enquiries with an optional offer step, one occupancy table for stays, holds
-- and blocks (one EXCLUDE constraint covers all three), an append-only event
-- log, owner accounts with e-mail login codes and sessions, and settings.
--
-- v2 data is carried over: pending → received, approved → confirmed with an
-- active stay, rejected → declined. Queued v2 mail jobs are NOT carried over:
-- their sealed approve/reject links belong to a flow that no longer exists.
-- Owners are created with `npm run owner -- add <e-mail>`.

-- Not carried over (see above). Dropped first so the new table can take its name.
DROP TABLE mail_outbox;

CREATE TABLE owners (
    id          bigserial   PRIMARY KEY,
    email       text        NOT NULL UNIQUE
                            CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 200),
    created_at  timestamptz NOT NULL
);

CREATE TABLE enquiries (
    id                  uuid        PRIMARY KEY,
    language            text        NOT NULL DEFAULT 'da' CHECK (language IN ('da', 'en', 'de')),
    name                text        NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
    email               text        NOT NULL CHECK (char_length(email) BETWEEN 3 AND 200),
    phone               text        NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
    checkin             date        NOT NULL,
    checkout            date        NOT NULL,
    guests              smallint    NOT NULL CHECK (guests BETWEEN 1 AND 6),
    message             text        NOT NULL DEFAULT '' CHECK (char_length(message) <= 1000),
    status              text        NOT NULL DEFAULT 'received'
                                    CHECK (status IN ('received', 'offered', 'confirmed', 'declined',
                                                      'withdrawn', 'lapsed', 'cancelled')),
    -- Part of the guest link signature: raising it invalidates every link sent so far.
    link_version        integer     NOT NULL DEFAULT 1 CHECK (link_version >= 1),
    -- SEQUENCE of the guest's calendar event, raised on every change or cancellation.
    ics_sequence        integer     NOT NULL DEFAULT 0 CHECK (ics_sequence >= 0),
    idempotency_key     text        UNIQUE CHECK (idempotency_key ~ '^[A-Za-z0-9_-]{16,128}$'),
    request_fingerprint bytea,
    created_at          timestamptz NOT NULL,
    updated_at          timestamptz NOT NULL,
    closed_at           timestamptz,
    reminded_at         timestamptz,
    CONSTRAINT enquiries_checkout_after_checkin CHECK (checkout > checkin),
    CONSTRAINT enquiries_closed_matches_status
        CHECK ((status IN ('received', 'offered', 'confirmed')) = (closed_at IS NULL))
);

CREATE INDEX enquiries_status_idx ON enquiries (status, created_at);
CREATE INDEX enquiries_email_idx ON enquiries (lower(email));

CREATE TABLE offers (
    id          bigserial   PRIMARY KEY,
    enquiry_id  uuid        NOT NULL REFERENCES enquiries (id) ON DELETE CASCADE,
    price_text  text        NOT NULL CHECK (char_length(price_text) BETWEEN 1 AND 500),
    terms_text  text        NOT NULL DEFAULT '' CHECK (char_length(terms_text) <= 4000),
    valid_until timestamptz NOT NULL,
    status      text        NOT NULL DEFAULT 'open'
                            CHECK (status IN ('open', 'accepted', 'declined', 'lapsed', 'withdrawn')),
    created_at  timestamptz NOT NULL,
    closed_at   timestamptz,
    CONSTRAINT offers_closed_matches_status CHECK ((status = 'open') = (closed_at IS NULL))
);

CREATE UNIQUE INDEX offers_one_open_per_enquiry ON offers (enquiry_id) WHERE status = 'open';
CREATE INDEX offers_open_valid_until_idx ON offers (valid_until) WHERE status = 'open';

-- Everything that occupies the calendar. Stays and holds belong to an
-- enquiry; blocks (owner's own use, other channels) do not. Periods are
-- half-open [arrival, departure), so back-to-back stays are allowed.
CREATE TABLE occupancy (
    id          bigserial   PRIMARY KEY,
    kind        text        NOT NULL CHECK (kind IN ('stay', 'hold', 'block')),
    enquiry_id  uuid        REFERENCES enquiries (id) ON DELETE CASCADE,
    period      daterange   NOT NULL CHECK (NOT isempty(period) AND NOT lower_inf(period) AND NOT upper_inf(period)),
    active      boolean     NOT NULL DEFAULT true,
    note        text        NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
    created_at  timestamptz NOT NULL,
    updated_at  timestamptz NOT NULL,
    CONSTRAINT occupancy_block_has_no_enquiry CHECK ((kind = 'block') = (enquiry_id IS NULL)),
    CONSTRAINT occupancy_no_overlap EXCLUDE USING gist (period WITH &&) WHERE (active)
);

CREATE UNIQUE INDEX occupancy_one_active_per_enquiry ON occupancy (enquiry_id) WHERE active AND enquiry_id IS NOT NULL;

-- Append-only history. Free text from the guest is never copied here; owner
-- messages to the guest and internal notes are (data.message / data.text).
CREATE TABLE events (
    id          bigserial   PRIMARY KEY,
    enquiry_id  uuid        REFERENCES enquiries (id) ON DELETE CASCADE,
    at          timestamptz NOT NULL,
    actor       text        NOT NULL CHECK (actor IN ('guest', 'owner', 'system')),
    owner_id    bigint      REFERENCES owners (id) ON DELETE SET NULL,
    type        text        NOT NULL CHECK (type ~ '^[a-z_]{2,40}$'),
    data        jsonb       NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX events_enquiry_idx ON events (enquiry_id, id);

CREATE TABLE mail_outbox (
    id              bigserial   PRIMARY KEY,
    enquiry_id      uuid        NOT NULL REFERENCES enquiries (id) ON DELETE CASCADE,
    event_id        bigint      REFERENCES events (id) ON DELETE CASCADE,
    kind            text        NOT NULL CHECK (kind IN (
                                    'owner_new_enquiry', 'owner_update', 'owner_reminder',
                                    'guest_receipt', 'guest_offer', 'guest_confirmed', 'guest_changed',
                                    'guest_declined', 'guest_lapsed', 'guest_cancelled', 'guest_link')),
    -- Stable RFC 5322 Message-ID reused on every retry so duplicates can be recognised.
    message_id      text        NOT NULL UNIQUE,
    -- cancelled: superseded before it was sent (e.g. an offer that was replaced).
    status          text        NOT NULL DEFAULT 'queued'
                                CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'cancelled')),
    attempts        integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts    integer     NOT NULL CHECK (max_attempts >= 1),
    next_attempt_at timestamptz NOT NULL,
    locked_by       text,
    locked_until    timestamptz,
    last_error      text,
    created_at      timestamptz NOT NULL,
    updated_at      timestamptz NOT NULL,
    sent_at         timestamptz,
    CONSTRAINT mail_outbox_lock_matches_status
        CHECK ((status = 'sending') = (locked_by IS NOT NULL AND locked_until IS NOT NULL))
);

CREATE INDEX mail_outbox_due_idx ON mail_outbox (next_attempt_at) WHERE status = 'queued';
CREATE INDEX mail_outbox_lease_idx ON mail_outbox (locked_until) WHERE status = 'sending';
CREATE INDEX mail_outbox_enquiry_idx ON mail_outbox (enquiry_id);

-- E-mail login: one row per requested code. owner_id is NULL when the address
-- is not an owner, so the response never reveals which addresses are owners.
CREATE TABLE owner_login_attempts (
    id_hash     bytea       PRIMARY KEY,
    owner_id    bigint      REFERENCES owners (id) ON DELETE CASCADE,
    code_hash   bytea       NOT NULL,
    attempts    integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    created_at  timestamptz NOT NULL,
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz
);

CREATE INDEX owner_login_attempts_owner_idx ON owner_login_attempts (owner_id, created_at);

CREATE TABLE owner_sessions (
    id_hash      bytea       PRIMARY KEY,
    owner_id     bigint      NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
    csrf_token   text        NOT NULL,
    user_agent   text        NOT NULL DEFAULT '' CHECK (char_length(user_agent) <= 200),
    created_at   timestamptz NOT NULL,
    last_seen_at timestamptz NOT NULL,
    expires_at   timestamptz NOT NULL
);

CREATE INDEX owner_sessions_owner_idx ON owner_sessions (owner_id);

-- One row. NULL reminder/retention means "off" / "not decided by the owner".
CREATE TABLE settings (
    id                    boolean     PRIMARY KEY DEFAULT true CHECK (id),
    reminder_after_days   integer     CHECK (reminder_after_days IS NULL OR reminder_after_days BETWEEN 1 AND 60),
    offer_validity_days   integer     NOT NULL DEFAULT 7 CHECK (offer_validity_days BETWEEN 1 AND 60),
    retention_days        integer     CHECK (retention_days IS NULL OR retention_days BETWEEN 30 AND 3650),
    retention_last_run_at timestamptz,
    calendar_token_hash   bytea,
    updated_at            timestamptz NOT NULL DEFAULT now()
);

INSERT INTO settings (id, reminder_after_days, offer_validity_days) VALUES (true, 3, 7);

-- Carry over v2 data -------------------------------------------------------

INSERT INTO enquiries (id, language, name, email, phone, checkin, checkout, guests, message, status,
                       idempotency_key, request_fingerprint, created_at, updated_at, closed_at)
SELECT id, 'da', name, email, phone, checkin, checkout, guests, message,
       CASE status WHEN 'pending' THEN 'received' WHEN 'approved' THEN 'confirmed' ELSE 'declined' END,
       idempotency_key, request_fingerprint, submitted_at, COALESCE(resolved_at, submitted_at),
       CASE WHEN status = 'rejected' THEN resolved_at END
FROM bookings;

INSERT INTO occupancy (kind, enquiry_id, period, active, created_at, updated_at)
SELECT 'stay', id, daterange(checkin, checkout, '[)'), true, resolved_at, resolved_at
FROM bookings WHERE status = 'approved';

INSERT INTO events (enquiry_id, at, actor, type, data)
SELECT id, submitted_at, 'guest', 'received', '{"migrated": true}'::jsonb FROM bookings;

INSERT INTO events (enquiry_id, at, actor, type, data)
SELECT id, resolved_at, 'owner', CASE status WHEN 'approved' THEN 'confirmed' ELSE 'declined' END,
       '{"migrated": true}'::jsonb
FROM bookings WHERE status <> 'pending';

DROP TABLE bookings;
