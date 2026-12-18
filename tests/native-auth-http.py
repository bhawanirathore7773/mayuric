"""Disposable HTTP API routing checks. HTTPS server variable is simulated by router."""
import http.client
import json
import os
import sys
import time
import unittest

assert os.environ.get("CI") == "true" and os.environ.get("MV_NATIVE_HTTP") == "DISPOSABLE_CI"
HOST = "127.0.0.1"
PORT = 8766
BASE = {"X-Req": "1", "X-Mayuric-Native": "1", "X-Test-Https": "1"}
PASSWORD = "Disposable!123"

def request(action, body=None, headers=None, query="", native=True):
    h = dict(BASE if native else {"X-Req": "1"})
    h.update(headers or {})
    data = None if body is None else json.dumps(body).encode()
    if data is not None:
        h["Content-Type"] = "application/json"
    conn = http.client.HTTPConnection(HOST, PORT, timeout=25)
    try:
        conn.request("GET" if data is None else "POST", "/api.php?a="+action+query, data, h)
        response = conn.getresponse()
        status = response.status
        cookies = [v for k,v in response.getheaders() if k.lower() == "set-cookie"]
        cache = response.getheader("Cache-Control", "")
        content = json.loads(response.read())
        if native:
            assert not cookies, "native response issued browser cookie"
            assert "no-store" in cache, "native response not no-store"
        return status, content, cookies
    finally:
        conn.close()

def bearer(pair):
    return {"Authorization": "Bearer "+pair["access_token"], "X-Mayuric-Account":pair["account_id"], "X-Posts-Account":pair["account_id"]}

def refresh(pair):
    return {"refresh_token":pair["refresh_token"]}, {"X-Mayuric-Account":pair["account_id"]}

class AuthHTTP(unittest.TestCase):
    def test_01_routes_and_cookie_isolation(self):
        credentials = {"username":"e2e_owner","password":PASSWORD}
        self.assertEqual(request("m_login",credentials,{"X-Test-Https":"0"})[0],403)
        self.assertEqual(request("m_login",credentials,{"Cookie":"gs_rt=invalid"})[0],403)
        self.assertEqual(request("m_login",credentials,{"Origin":"https://example.test"})[0],403)
        self.assertEqual(request("m_login",credentials,{"Sec-Fetch-Site":"same-origin"})[0],403)
        self.assertEqual(request("m_login")[0],405)
        self.assertEqual(request("m_login",{"username":"native_missing","password":PASSWORD})[0],401)
        status, web, cookies = request("login",credentials,native=False)
        self.assertEqual(status,200)
        self.assertEqual(web["ok"],1)
        cookie = "; ".join(x.split(";",1)[0] for x in cookies)
        self.assertIn("gs_rt=",cookie)
        self.assertEqual(request("me",headers={"Cookie":cookie},native=False)[1]["me"]["username"],"e2e_owner")
        status, a, _ = request("m_login",credentials)
        self.assertEqual(status,200)
        self.assertEqual(request("me",headers=bearer(a))[1]["me"]["username"],"e2e_owner")
        self.assertEqual(request("me",headers={**bearer(a),"X-Mayuric-Account":"999"})[0],409)
        self.assertEqual(request("me",headers={**bearer(a),"X-Mayuric-Native":"0"})[0],403)
        self.assertEqual(request("p_config",headers={**bearer(a),"X-Posts-Account":"999"})[0],409)
        self.assertEqual(request("p_config",headers=bearer(a))[1]["enabled"],False)
        self.assertEqual(request("p_react",{"pk":"aaaaaaaaaaa","emoji":1},bearer(a))[0],403)
        self.assertEqual(request("me",headers={"X-Mayuric-Account":a["account_id"]})[0],401)
        bdy,h = refresh(a)
        status,b,_ = request("m_refresh",bdy,h)
        self.assertEqual(status,200)
        self.assertEqual(request("me",headers=bearer(a))[0],401)
        self.assertEqual(request("me",headers=bearer(b))[0],200)
        self.assertEqual(request("m_refresh",bdy,h)[0],401)
        self.assertEqual(request("me",headers=bearer(b))[0],401)
        # Native replay must not invalidate the independent legacy cookie session.
        self.assertEqual(request("me",headers={"Cookie":cookie},native=False)[1]["me"]["username"],"e2e_owner")
        self.assertEqual(request("logout",{},{"Cookie":cookie},native=False)[0],200)
    def test_02_signup_and_logout(self):
        creds={"username":"native_signup","name":"Native Test","password":PASSWORD}
        self.assertEqual(request("m_signup",creds)[0],426)
        status,a,_=request("m_login",{"username":"e2e_outsider","password":PASSWORD})
        self.assertEqual(status,200)
        self.assertEqual(request("me",headers=bearer(a))[1]["me"]["username"],"e2e_outsider")
        body,headers=refresh(a)
        self.assertEqual(request("m_logout",body,headers)[0],200)
        self.assertEqual(request("m_logout",body,headers)[0],200)
        self.assertEqual(request("me",headers=bearer(a))[0],401)
    def test_03_disabled_gate(self):
        # Second server process has feature flag disabled via its disposable config.
        global PORT
        saved=PORT
        try:
            PORT=8767
            self.assertEqual(request("m_login",{"username":"e2e_owner","password":PASSWORD})[0],503)
            self.assertEqual(request("me",native=False)[0],200)
        finally:
            PORT=saved

if __name__ == "__main__":
    unittest.main(verbosity=2)
