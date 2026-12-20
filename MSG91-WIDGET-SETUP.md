# Mayuric phone verification on Hostinger

The installed website uses the same web client as Safari and Chrome. Keep the existing two widget assignments. Verify the IDs and delivery routes in the owner’s MSG91 workspace before testing. Both IDs are public identifiers.

| Setting in protected config.php | Widget ID | Purpose |
| --- | --- | --- |
| MV_AUTH_MSG91_WIDGET_ID | 366c74654b5a323135353833 | Server Widget API for Forgot Password and the default Add Phone flow |
| MV_AUTH_MSG91_WEB_WIDGET_ID | 366c73676c6a383131363435 | Default browser popup for phone signup, OTP login and the optional popup in Add Phone |

## Server configuration

1. Back up files and database. Keep `mayuric-private/environment.php` outside `public_html`, loaded by the existing `require_once dirname(__DIR__).'/mayuric-private/environment.php';` in `config.php`. A separate dotenv loader is unnecessary. Do not publish a diagnostic PHP page.
2. In that private file set `MSG91_AUTHKEY` with PHP `putenv` to the current server key. Set `MSG91_TOKEN_AUTH` the same way using the browser widget's tokenAuth. The browser receives the tokenAuth. Never put the server key in JS, logs or source control. Clear any stale `MSG91_WEB_WIDGET_ID` environment override, which takes precedence over the browser constant. Remove temporary diagnostics.
3. Set each widget constant once as above, keep `APP_ENV` set to `production`, `MV_AUTH_PHONE_ENABLED` and `MV_AUTH_WEB_OTP_LOGIN` true, and `MV_AUTH_SMS_PROVIDER` set to `msg91_widget`. Preserve the database connection, working consent URLs, consent version and phone encryption settings. Recovery by new phone is independent of ordinary password reset. Rotate exposed credentials privately. Preserve existing key material for a planned data migration before changing a phone master key.
4. Confirm PHP sodium, cURL, TLS certificate validation, outbound HTTPS, update permissions for the schema and the dashboard feature switches. Restrict the MSG91 Authkey to confirmed server egress addresses. Hostinger's website IP can differ from its IPv4 or IPv6 egress. Check with the host before adding an address from blocked request logs.
5. For the server route verify mobile number delivery, an active SMS channel with available credits, approved routing, six digits and the same lifetime as Mayuric (default five minutes). Server calls cannot complete a browser CAPTCHA. Use a compatible server flow, keeping browser anti-abuse controls, local proof of work, retry limits and phone binding. Check the allowed site origin, channel, and matching tokenAuth on the browser widget.

## Checks on staging

- Sign up with a verified phone and separately with Skip for now. Check that the latter has no verified phone and offers Add Phone. Confirm the account security reminder goes straight to the form.
- On an iPhone and Android, use Add Phone → Send code by SMS, enter the newest code, then the current password. Test an incorrect code, expiry, delayed resend, cancellation and a retry. Also test the popup and OTP login. Popup completion alone must never create a session.
- Forgot Password requests an SMS for both linked and unlinked numbers in the new browser flow. This has a provider cost. After proof of phone control, confirm that a linked account shows its username before reset. An unlinked number should show a clear error and receive no reset grant. Existing older API clients retain a generic send response.
- Check the same attempt in MSG91 OTP logs and PHP logs. A rejected send, an accepted request without carrier delivery and a rejected verification are distinct. For support retain only the time, operation and sanitized result or HTTP status. Never share keys, OTPs, phone numbers or raw provider payloads.
- For the chat and feed update, verify schema migration for `users.story_posted` and `mv_chat_prefs`. The code adds missing columns on use. Test on a copy first. Clear-site storage removes local wallpaper and nickname preferences. Disappearing messages and Delete chat only clear your view.

## MSG91 references

- [Web SDK setup](https://msg91.com/help/sendotp/how-to-integrate-the-new-login-with-otp-widget)
- [Send OTP](https://docs.msg91.com/en/otp-widget/send-otp-1)
- [Verify OTP](https://docs.msg91.com/en/otp-widget/verify-otp)
- [Verify access token](https://docs.msg91.com/en/otp-widget/verify-access-token)
