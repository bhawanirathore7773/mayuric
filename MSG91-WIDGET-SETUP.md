# MSG91 default OTP Widget — server-side setup (no deployment)

## Dashboard
Use an OTP Widget configured with **Mobile Number**, SMS primary channel, MSG91 default sender/template/routing, 6 digits, five-minute expiry, resend at least 30 seconds, maximum attempts at most five where supported. Disable provider CAPTCHA and invisible OTP for server-side Widget API compatibility; Mayuric still enforces its own proof-of-work. Do not enable Magic Link, email or alternate delivery in this phone-only integration. MSG91 documents its default configuration as not requiring customer-owned DLT registration; custom templates use a different billing path. Confirm provider KYC, permitted use, country coverage, subscription credits and charges. The free subscription does not promise unlimited free SMS.

Copy the Widget ID from widget details/integration. Create an Authkey authorized for the Widget APIs; restrict it to verified Hostinger outbound IP addresses. Never share the key, include it in JS, commit it, or upload test logs. No tokenAuth or front-end SDK is required.

Official references:
- https://docs.msg91.com/otp-widget
- https://docs.msg91.com/en/otp-widget/send-otp-1
- https://docs.msg91.com/en/otp-widget/verify-otp
- https://docs.msg91.com/en/otp-widget/verify-access-token
- https://msg91.com/help/sendotp/how-to-integrate-the-new-login-with-otp-widget/msg91-otp-widget-subscription-

## Hostinger configuration (protected existing config.php)
Merge, do not duplicate or overwrite the existing database/config/key values. Set APP_ENV to production, never configure MV_AUTH_SMS_LOG for production. Preserve existing MV_AUTH_MASTER_KEY, MV_AUTH_BOX_KEYS and MV_AUTH_BOX_ACTIVE. If this is genuinely the first phone-auth setup, generate a unique 32-byte hex root locally with php -r 'echo bin2hex(random_bytes(32)), PHP_EOL;' and back it up privately.

    define('APP_ENV', 'production');
    define('MV_AUTH_PHONE_ENABLED', true);
    define('MV_AUTH_SMS_PROVIDER', 'msg91_widget');
    define('MV_AUTH_MSG91_KEY', 'YOUR_SERVER_AUTHKEY');
    define('MV_AUTH_MSG91_WIDGET_ID', 'YOUR_WIDGET_ID');
    define('MV_AUTH_MASTER_KEY', 'YOUR_EXISTING_64_HEX_KEY');
    define('MV_AUTH_RECOVERY_ENABLED', false);

Signup additionally requires actual HTTPS MV_AUTH_TERMS_URL, MV_AUTH_PRIVACY_URL, MV_AUTH_GUIDELINES_URL and MV_AUTH_CONSENT_VERSION. Leave existing configuration unchanged if already correct. MV_AUTH_MSG91_TEMPLATE and MV_AUTH_MSG91_VARIABLE are only required for the older direct Flow transport (provider 'msg91'), not this Widget mode. Never regenerate an existing root to switch providers.

## Migration & acceptance
This increment updates public_html/auth_security.php only at runtime; upload from the same approved commit as the rest of the application. Additive mv_auth_widget_requests table references mv_auth_otp_requests(id) with delete cascade; initialize on staging with actual PHP/MySQL DDL permissions. PHP cURL, sodium, TLS verification and outbound HTTPS to api.msg91.com required. Local OTP HMAC rows remain usable until expiry; switching away from widget or changing widget ID invalidates outstanding widget verification requests, so users must request a fresh code. Existing verified phone accounts and local grants are unchanged. Resend uses a newly rate-limited sendOtp and supersedes the previous local request on successful send; does not expose retryOtp to clients. Provider verification is bounded by network timeouts while holding the individual local OTP row lock; timeout, malformed data, wrong verified identifier, duplicate provider request, expired/replayed code or token all fail closed. No raw provider JWT is stored or returned. Unknown reset numbers still receive generic responses and no provider send. Existing local rate limits remain authoritative.

Test staging with a real controlled phone: signup, wrong OTP, resend, expiry, forgot password, attach, cross-device denial, replay denial, existing username login, account session revocation, provider balance/availability, and privacy of logs/network responses. Confirm widget API response formats and IP restrictions against real traffic; CI uses synthetic contract responses only. Do not enable production until acceptance and backups are verified. No deployment performed.
