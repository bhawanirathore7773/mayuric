# Mayuric V2 deployment checklist

This is a PHP/MySQL PWA, not a native Android/iOS package. Deploy to a staging copy first. Back up the production database and public_html. Preserve config.php, uploads/, and existing music/ assets; config.php is not in Git. Never replace credentials with placeholders. Deploy index.html, api.php, chat_privacy.php, sw.js, .htaccess, and gifs/ together, plus optional music/ catalog. Do not upload .git or development documentation to public_html. Database user needs CREATE privileges for additive migrations. Confirm fileinfo, GD, cURL, OpenSSL, PDO MySQL and mbstring.

Optional GIPHY integration: create an appropriate web API key at https://developers.giphy.com/ and add define('GIPHY_PUBLIC_KEY', 'your-web-key'); to the existing config.php. Apply for production approval as required. The browser sends search terms to GIPHY. Local originals and provider results are separate; no bulk download of provider assets. Follow attribution and integration rules at https://developers.giphy.com/docs/api/best-practices/.

Voice recordings use a private directory outside public_html: define('VOICE_PRIVATE_DIR', '/absolute/private/path/voice'); only if needed. Check PHP and hosting upload limits (6 MB for voice), storage permissions, audio playback and seeking on iOS Safari and Android Chrome. Do not expose the private directory through HTTP.

Calls: configure a dedicated TURN service through existing TURN_URL, TURN_USER and TURN_PASS constants; prefer expiring credentials for production. Browser/device/network determine actual HD quality; no HDR guarantee. Verify Wi-Fi, mobile data, network switching, permissions, and group calls separately.

Push: use HTTPS, enable device permission; iOS requires a Home Screen installation and user interaction. Existing push mechanism fetches notification details with authenticated session. Verify follow, follow request, acceptance, message requests, and generic locked-message previews on actual devices.

Before merge/deploy run php -l api.php, php -l chat_privacy.php, node syntax checks for inline JS and sw.js. Then use two independent test accounts: send/receive, typing for 15 seconds, read receipts, single emoji, attach dismiss, GIF playback and search, voice recording and retry, story layout across devices, long-press profile and inbox actions, archive/clear only for own account, lock PIN/pattern, direct link and media authorization while locked, relock on background, private push preview, calls. Check server logs and SQL errors. This branch has not been tested on production. Do not deploy until these tests pass.


## Mobile composer / iOS gesture follow-up

Use the complete updated repository ZIP, not an old index.html or the previous main ZIP. The feature requires matching api.php and chat_privacy.php. Upload all changed files together to staging; preserve live config.php, uploads/ and private voice storage. Refresh the installed PWA after deployment.

Device acceptance tests: normal chat tap opens it; hold for ~430 ms opens app actions without Safari link preview; scroll cancels hold; hold the Mayuric heading for ~520 ms opens the PIN/pattern screen without text selection; archive and restore; lock, relock and test direct links/media from two accounts. With iOS keyboard visible, tap GIF once, verify dock uses keyboard space, tap keyboard icon or message input to return without losing draft. Test GIF search/categories and offline originals. Hold mic after granting permission, release to preview, delete or send; verify draft remains, keyboard stays when supported, timer/waveform and playback. Test keyboard permission dialogs, orientation changes, and Android Chrome. Verify Sent relative time and Seen status. The browser controls the actual keyboard animation and microphone permission prompt; physical device testing is required. The latest JavaScript and service worker syntax checks passed; PHP/database/live device tests have not been performed.
