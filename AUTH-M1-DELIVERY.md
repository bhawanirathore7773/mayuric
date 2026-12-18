# M1 authentication implementation — release HOLD

## Runtime
Update api.php, auth_security.php, native_auth.php, index.html, auth-m1.js, auth-m1.css and profile-edit.css together. Authentication assets load only on login/signup/recovery/phone attachment; profile editor CSS is separately budgeted. No secret or live configuration is included. Existing sessions and usernames remain usable. Browser login never creates users. New browser signup fails closed unless phone verification and owner-approved policy URLs are configured. Native HTTP signup returns 426 until the native verified signup flow is implemented; native login and existing sessions remain supported.

## Configuration (protected config.php, do not commit)
- MV_AUTH_PHONE_ENABLED: true after staging verification.
- MV_AUTH_MASTER_KEY: 64 lowercase hex characters from a cryptographically secure 32-byte random key. Back up securely; changing this without migration breaks phone lookups and encryption.
- MV_AUTH_SMS_PROVIDER: msg91; MV_AUTH_MSG91_KEY, MV_AUTH_MSG91_TEMPLATE, optional MV_AUTH_MSG91_VARIABLE (default OTP). Use an approved DLT template and map the exact variable.
- MV_AUTH_SMS_HOURLY_CAP: default 100 attempted SMS/hour, adjust only after cost review.
- MV_AUTH_CONSENT_VERSION, MV_AUTH_TERMS_URL, MV_AUTH_PRIVACY_URL, MV_AUTH_GUIDELINES_URL: owner-reviewed published HTTPS notices; signup fails closed without all.
- MIN_AGE: default 18, never below 18 in this implementation.
- APP_ENV=dev and MV_AUTH_SMS_LOG: isolated testing only; protected directory outside every webroot, never set in production.
- PHP sodium and curl; HTTPS and WebCrypto required. DB username must be a complete single-column UNIQUE index.

Provider reference: https://docs.msg91.com/en/sms/send-sms. Register entity/sender/template with the provider as applicable before enabling; verify actual delivery and Android/iOS autofill with approved template. No SMS was sent to real numbers during implementation.

## Database and operation
Lazy additive tables: mv_auth_otp_requests, mv_auth_phone_accounts, mv_auth_consents, mv_auth_username_history. Rename is limited to once per 14 days, old names reserved and redirected for 30 days; signup and rename share a short database advisory lock. Optional MV_AUTH_CACHE_DIR is an existing protected writable directory outside all webroots; APCu preferred, fixed 4096 file slots fallback, no cache when unavailable. Three-second cache is advisory only; final write checks the DB and unique constraint. Phone is encrypted with a separate derived sodium key and HMAC lookup index. OTPs have per-request HMAC, five attempts and five-minute expiry; grants are purpose/phone/device bound, hashed, single-use (signup/attach 15 min, reset 10 min). Reset revokes browser and native token anchors. Default one verified account per phone. Existing accounts can attach phone after OTP and password, with a dismissible in-app phone reminder. Browser login requires a one-time proof of work after three failed attempts on the same device/identifier and locks the pair for 15 minutes after eight failures. Reset clears the current device's pair state. Rate counters remain bounded; distributed-abuse and timing benchmarks remain release gates. Back up database before enabling. No destructive down migration: disable phone flag, preserve tables and restore code only if compatible; do not restore old implicit login creation. Opportunistic OTP expiry cleanup is bounded; dedicated scheduled cleanup and account-erasure integration still required.

## Open gates
Not release-ready: browser/real device CI, production SMS and DLT, security abuse/concurrency review, reset enumeration timing measurements, account deletion/retention integration and consent review. Still outstanding: native login PoW/lockout UI, status middleware, session version/device UI, notification/audit integration, username benchmark and admin-editable policy, provider alternatives, lost-phone/admin approval, change verified phone, onboarding checklist, full native wizard, full profile extensions and remaining F1–F9 requirements. Do not deploy or claim compliance.

## Session security increment
Additive `users.sess_ver`, `tokens.sess_ver` and `mv_auth_sessions`; existing tokens start at version zero. Password reset/change and explicit log-out-everywhere invalidate token anchors and increment version. Browser security screen lists up to 100 active tracked sessions; previously untracked browser tokens appear after use. Revocation is owner-scoped, all-device revocation requires password. Browser new-device and password-change notices use fixed notification text. Native issuance registers session metadata; native device identity alerts, independent audit, coarse IP data, security recovery deep link and mandatory phone grace remain pending. Legacy phone reminder is inline in Home rather than a floating overlay. No deployment.
