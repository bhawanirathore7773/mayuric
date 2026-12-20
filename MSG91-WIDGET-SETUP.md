# MSG91 default OTP Widget — server-side setup (no deployment)

## Mayuric widget assignments

| Purpose | PHP constant | Widget ID | CAPTCHA | Invisible OTP |
| --- | --- | --- | --- | --- |
| Browser popup for signup, Add phone and OTP login | `MV_AUTH_MSG91_WEB_WIDGET_ID` | `366c73676c6a383131363435` | On | Off |
| Server API for Forgot Password | `MV_AUTH_MSG91_WIDGET_ID` | `366c74654b5a323135353833` | Off | Off |

Set both constants in the protected config.php. Keep MSG91_AUTHKEY and MSG91_TOKEN_AUTH in the private environment. Remove any stale MSG91_WEB_WIDGET_ID override from environment.php, since it takes priority over the web constant. To test a reset, use a new code requested for an account that already has a verified phone. The public auth_config endpoint reports only the browser widget ID.

## Server widget dashboard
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
    define('MV_AUTH_MSG91_WIDGET_ID', '366c74654b5a323135353833');
    define('MV_AUTH_MASTER_KEY', 'YOUR_EXISTING_64_HEX_KEY');
    define('MV_AUTH_RECOVERY_ENABLED', false);

Signup additionally requires actual HTTPS MV_AUTH_TERMS_URL, MV_AUTH_PRIVACY_URL, MV_AUTH_GUIDELINES_URL and MV_AUTH_CONSENT_VERSION. Leave existing configuration unchanged if already correct. MV_AUTH_MSG91_TEMPLATE and MV_AUTH_MSG91_VARIABLE are only required for the older direct Flow transport (provider 'msg91'), not this Widget mode. Never regenerate an existing root to switch providers.

## Migration & acceptance
This increment updates public_html/auth_security.php only at runtime; upload from the same approved commit as the rest of the application. Additive mv_auth_widget_requests table references mv_auth_otp_requests(id) with delete cascade; initialize on staging with actual PHP/MySQL DDL permissions. PHP cURL, sodium, TLS verification and outbound HTTPS to api.msg91.com required. Local OTP HMAC rows remain usable until expiry; switching away from widget or changing widget ID invalidates outstanding widget verification requests, so users must request a fresh code. Existing verified phone accounts and local grants are unchanged. Resend uses a newly rate-limited sendOtp and supersedes the previous local request on successful send; does not expose retryOtp to clients. Provider verification is bounded by network timeouts while holding the individual local OTP row lock; timeout, malformed data, wrong verified identifier, duplicate provider request, expired/replayed code or token all fail closed. No raw provider JWT is stored or returned. Unknown reset numbers still receive generic responses and no provider send. Existing local rate limits remain authoritative.

Test staging with a real controlled phone: signup, wrong OTP, resend, expiry, forgot password, attach, cross-device denial, replay denial, existing username login, account session revocation, provider balance/availability, and privacy of logs/network responses. Confirm widget API response formats and IP restrictions against real traffic; CI uses synthetic contract responses only. Do not enable production until acceptance and backups are verified. No deployment performed.


## Optional default Web SDK popup (new)
Mayuric's website is a plain HTML/JavaScript PHP PWA, not React. The optional popup is used for new signup and logged-in phone attachment, and (only with a separate opt-in) OTP login for an existing verified phone. Password login, forgot password, lost-phone recovery and native clients keep their existing server-controlled OTP transport. No webhook is required; skip the deprecated Webhook screen and leave User Existence Validation unset for signup.
  
1. In MSG91 > OTP > Widgets, select the web widget `366c73676c6a383131363435`. Use mobile numbers with India enabled and an active delivery channel. Use six digits, limited resend/attempts, CAPTCHA enabled, no demo credentials, no magic link, no invisible OTP. Configure allowed web origins/domains in the widget/token dashboard where available. Use the separate server widget listed above for password reset.
2. In OTP > Tokens create or select a **widget token** and restrict its allowed domain to the site's exact HTTPS hostname if your account supports this. This is the value of `MSG91_TOKEN_AUTH`; it is intentionally public and not the secret account Authkey. Never use an Authkey in its place.
3. Rotate any account Authkey that appeared in chat/screenshots; use a replacement with least privilege and verified Hostinger outbound IP restrictions. Set `MSG91_AUTHKEY` and `MSG91_TOKEN_AUTH` in the running PHP environment. Use the widget token paired with the browser widget. PHP reads the env via getenv; .env.example is illustrative, not an automatically loaded dotenv file.
4. Merge these settings into the **existing protected** config.php (keep DB settings, encryption keys, and consent URLs):
   
       define('MV_AUTH_PHONE_ENABLED', true);
       define('MV_AUTH_SMS_PROVIDER', 'msg91_widget');
       // Use the server API widget for resets.
       define('MV_AUTH_MSG91_WIDGET_ID', '366c74654b5a323135353833');
       define('MV_AUTH_MSG91_WEB_WIDGET_ID', '366c73676c6a383131363435');
       define('MV_AUTH_WEB_OTP_LOGIN', true); // optional; false keeps password-only login
   
   Legacy MV_AUTH_MSG91_KEY remains compatible for the previous server-only transport, but the web SDK requires MSG91_AUTHKEY from the environment. Do not expose the key via phpinfo or debug logs.
5. Hostinger shared PHP hosting without a process-env dashboard: create a private directory **outside** public_html (e.g. /home/uYOURID/domains/YOURDOMAIN/private), mode 0700, with separate files msg91-authkey and msg91-token-auth, mode 0600. Use File Manager or SSH to paste the rotated server key and widget token into the respective private files (one line each). At the top of existing protected config.php, before the auth code is loaded, optionally bootstrap the PHP process variables:
   
       $msg91Private = dirname(__DIR__).'/private';
       foreach (['MSG91_AUTHKEY'=>'msg91-authkey','MSG91_TOKEN_AUTH'=>'msg91-token-auth'] as $envName=>$file) {
           $path = $msg91Private.'/'.$file;
           if (getenv($envName) === false && is_file($path) && is_readable($path)) {
               putenv($envName.'='.trim((string)file_get_contents($path)));
           }
       }
   
   This example assumes config.php is in public_html and private is its sibling; adjust the actual absolute path if config.php is already outside the document root. Don't upload credential files, .env, .env.example, tests, GitHub workflow or docs into public_html. Only use private files readable by the PHP account; restart PHP if required by hosting configuration. If environment configuration is available directly, use it instead.
6. Runtime upload from the same reviewed commit: public_html/api.php, auth_security.php, auth-m1.js, auth-wizard.js, index.html and .htaccess. Backup files and database first. The additive mv_auth_web_widget_proofs table has a foreign key to the local OTP requests and stores only the provider token SHA-256 digest; existing migration permissions are required. PHP cURL, sodium, HTTPS and outgoing TLS to control.msg91.com and api.msg91.com are required.

### Security and staging acceptance
The website obtains a local rate-limited, device/purpose/phone-bound request before initializing the widget. The SDK script is loaded lazily with two hosts and default UI. It owns SMS, resend, captcha and OTP submission. The browser proof uses POST https://control.msg91.com/api/v5/widget/verifyAccessToken with the server environment Authkey and callback access token in the JSON body; only an HTTP success with provider success and verified matching Indian phone results in a local one-time grant. Any supported signed issued-at/expiry/widget identity claims are checked after provider validation. Provider rejection, wrong identifier, replay, cross-device, expiry and wrong purpose fail closed. OTP login consumes a short-lived grant in the same DB transaction that creates Mayuric's own session anchor and never creates an unknown account. Signup/attach still need their existing validations, consent and current password where applicable.

The public client token means MSG91 sends/resends can be initiated outside Mayuric's API, so local limits remain authoritative for Mayuric requests and grants but cannot cap all provider SMS charges. Set provider-side country/domain, CAPTCHA, resend/attempt and spending protections. Confirm actual default-template limits and charges: the provider's free widget plan does not promise free SMS, and certain account-level restrictions may not apply to the default template. For strict server-controlled sending leave MSG91_TOKEN_AUTH unset and use the first integration. Disable all demo credentials in widgets whose tokens this account Authkey can validate. The SDK executes third-party code in the browser; CSP permits specific vendor/captcha/CDN origins, not arbitrary script origins. The locally downloaded SDK included provider debug logging and optional geo/analytics scripts; Mayuric does not log access tokens or OTPs, and CSP does not allow the optional geo/analytics origins. Test current SDK behavior and privacy disclosures before enabling it.
   
Test on staging: verify the dashboard Logs show an OTP to a controlled Indian number, enter a wrong OTP, use the widget resend, close/reopen, wait for expiry and retry, complete signup, login with OTP for that verified account, verify an unknown login doesn't create an account, attach phone (still needs password), ensure reset continues to avoid unknown-number sends, verify cross-device and reused access token denial, password login, native login, CAPTCHA and both script hosts. Verify actual callback/verifyAccessToken response contract (including identifier format and JWT claims), domain limits, provider billing and server API CAPTCHA compatibility. No real OTP was sent in CI. Local tests: `node --test tests/msg91-widget.test.cjs`; database regressions run in disposable Native CI. Never use a real phone/key in synthetic tests. No deployment.


### Access-token transport correction
The browser popup uses the [MSG91 Web SDK playbook](https://control.msg91.com/app/assets/ai-skills/msg91-otp-widget/SKILL.md) contract at `control.msg91.com`. The existing server-controlled reset and native paths continue to use the [Verify Access Token API](https://docs.msg91.com/en/otp-widget/verify-access-token) at `api.msg91.com` with the Authkey header. Verification still requires a successful provider response, matching phone identity, an active local request and single-use proof/grant checks. A failed browser proof is described as unconfirmed phone verification rather than an incorrect OTP. Provider transport and response failures log only the allowlisted operation, numeric HTTP/cURL status or a generic category, not credentials, tokens, phone numbers or response bodies. No database migration is required; no production deployment was performed; verify real provider delivery and token acceptance from the target host before release. Do not manually redeem a user's one-time access token or weaken validation to work around host-side failures.

### Provider-rejection troubleshooting
If the browser verifies the OTP but Hostinger reports that verification could not be confirmed, inspect PHP logs for `Mayuric MSG91 verifyAccessToken result=`. A fixed reason such as ip_not_whitelisted, invalid_authkey, authkey_rejected, access_token_replayed, access_token_rejected, provider_unauthorized or unexpected_success_shape distinguishes provider failure classes without logging response text, phone data or credentials. Confirm a replacement server Authkey is active, belongs to the same account as the Widget, has access to Widget APIs, and whitelists the actual hosting egress IP if IP security is enabled. Never disable provider verification or bypass the matching-phone check. A provider-success identifier is accepted only as an exact Indian country-code phone string or lossless integer, and is still matched to the locally recorded number. No automatic token retry is added because verification tokens are one-time. No production changes.
