#!/usr/bin/env bash
# Disposable local Apache TLS fixture; no production URLs or credentials.
set -euo pipefail
[[ "${CI:-}" == true && "${MV_APACHE_REHEARSAL:-}" == YES ]] || { echo "CI fixture only" >&2; exit 1; }
root="$(mktemp -d /tmp/mv-apache.XXXXXXXX)"
cleanup(){ sudo apache2 -f "$root/httpd.conf" -k stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
chmod 755 "$root"
mkdir -p "$root/web/uploads/"{posts,chat,stories} "$root/web/tools" "$root/web/tests" "$root/web/mobile" "$root/web/.git" "$root/web/.well-known/acme-challenge"
cp .htaccess "$root/web/.htaccess"
printf 'fixture landing page' > "$root/web/index.html"
printf 'fixture media handler' > "$root/web/api.php"
printf 'synthetic private marker' > "$root/web/config.php"
for file in posts-schema.sql db.sql.gz error.log backup.zip tools/check.php tests/test.php mobile/App.tsx .git/config uploads/chat/aaaaaaaaaaaaaaaaaaaa.jpg uploads/posts/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg uploads/stories/not-valid.jpg; do printf 'synthetic private marker' > "$root/web/$file"; done
printf 'never serve this static story' > "$root/web/uploads/stories/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg"
printf 'acme-fixture' > "$root/web/.well-known/acme-challenge/test"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' -keyout "$root/key.pem" -out "$root/cert.pem" >/dev/null 2>&1
cat > "$root/httpd.conf" <<CONF
ServerRoot "/etc/apache2"
ServerName localhost
PidFile "$root/httpd.pid"
ErrorLog "$root/error.log"
Listen 127.0.0.1:18081
Listen 127.0.0.1:18443
LoadModule mpm_event_module /usr/lib/apache2/modules/mod_mpm_event.so
LoadModule authz_core_module /usr/lib/apache2/modules/mod_authz_core.so
LoadModule authz_host_module /usr/lib/apache2/modules/mod_authz_host.so
LoadModule dir_module /usr/lib/apache2/modules/mod_dir.so
LoadModule mime_module /usr/lib/apache2/modules/mod_mime.so
LoadModule rewrite_module /usr/lib/apache2/modules/mod_rewrite.so
LoadModule headers_module /usr/lib/apache2/modules/mod_headers.so
LoadModule socache_shmcb_module /usr/lib/apache2/modules/mod_socache_shmcb.so
LoadModule ssl_module /usr/lib/apache2/modules/mod_ssl.so
User www-data
Group www-data
TypesConfig /etc/mime.types
DocumentRoot "$root/web"
<Directory "$root/web">
    Options -Indexes
    AllowOverride All
    Require all granted
</Directory>
<VirtualHost 127.0.0.1:18443>
    SSLEngine on
    SSLCertificateFile "$root/cert.pem"
    SSLCertificateKeyFile "$root/key.pem"
</VirtualHost>
CONF
sudo apache2 -t -f "$root/httpd.conf"
sudo apache2 -f "$root/httpd.conf" -k start
# Only this self-signed loopback fixture uses -k; production probes must verify TLS.
url=https://127.0.0.1:18443
for i in $(seq 1 10); do if curl -kfsS "$url/index.html" >/dev/null; then break; fi; sleep 1; done
curl -kfsS -D "$root/headers" "$url/index.html" | grep -q 'fixture landing page'
for header in strict-transport-security content-security-policy x-content-type-options x-frame-options referrer-policy permissions-policy; do grep -qi "^$header:" "$root/headers"; done
echo 'PASS actual Apache TLS response includes security headers'
curl -sS -D "$root/redirect" -o /dev/null http://127.0.0.1:18081/index.html
grep -Eq '^HTTP/1\.[01] 301' "$root/redirect"
grep -qi '^Location: https://' "$root/redirect"
echo 'PASS actual Apache HTTP redirects to HTTPS'
for file in config.php posts-schema.sql db.sql.gz error.log backup.zip tools/check.php tests/test.php mobile/App.tsx .git/config uploads/chat/aaaaaaaaaaaaaaaaaaaa.jpg uploads/posts/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg uploads/stories/not-valid.jpg; do
 status="$(curl -ksS -o "$root/body" -w '%{http_code}' "$url/$file")"
 [[ "$status" == 403 || "$status" == 404 ]] || { echo "Unexpected status $status for $file" >&2; exit 1; }
 ! grep -q 'synthetic private marker' "$root/body"
done
echo 'PASS actual Apache denies sensitive paths and raw private files'
[[ "$(curl -kfsS "$url/uploads/stories/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg")" == 'fixture media handler' ]]
echo 'PASS actual Apache rewrites valid legacy Story URL to API handler'
[[ "$(curl -kfsS "$url/.well-known/acme-challenge/test")" == 'acme-fixture' ]]
echo 'PASS HTTPS ACME challenge path remains available'
