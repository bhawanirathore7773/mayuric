"""Actual PHP HTTP routes with disposable database and simulated HTTPS indicator."""
import http.client
import json
import os
import subprocess
import unittest
from pathlib import Path
assert os.environ.get("CI")=="true" and os.environ.get("MV_NATIVE_HTTP")=="DISPOSABLE_CI"
PORT=8768
BASE={"X-Req":"1","X-Mayuric-Native":"1","X-Test-Https":"1"}
PK="Native00000"
def call(action,body=None,headers=None,query="",multipart=None):
    h={**BASE,**(headers or {})}
    data=None if body is None else json.dumps(body).encode()
    if body is not None: h["Content-Type"]="application/json"
    if multipart is not None:
        attempt,image=multipart
        boundary='MayuricNativeFixtureBoundary'
        h['Content-Type']='multipart/form-data; boundary='+boundary
        data=(f'--{boundary}\r\nContent-Disposition: form-data; name="attempt"\r\n\r\n{attempt}\r\n--{boundary}\r\nContent-Disposition: form-data; name="media"; filename="fixture.jpg"\r\nContent-Type: image/jpeg\r\n\r\n').encode()+image+(f'\r\n--{boundary}--\r\n').encode()
    conn=http.client.HTTPConnection("127.0.0.1",PORT,timeout=40)
    try:
        conn.request("GET" if data is None else "POST","/api.php?a="+action+query,data,h)
        res=conn.getresponse()
        raw=res.read()
        assert not res.getheader("Set-Cookie"),"native cookie"
        assert "no-store" in res.getheader("Cache-Control",""),"cache policy"
        return res.status,json.loads(raw) if "application/json" in res.getheader("Content-Type","") else raw
    finally: conn.close()
def chunk_form(action,token,data,headers,offset=None):
    boundary='MayuricNativeChunkBoundary'
    fields=f'--{boundary}\r\nContent-Disposition: form-data; name="token"\r\n\r\n{token}\r\n'
    if offset is not None:
        fields+=f'--{boundary}\r\nContent-Disposition: form-data; name="offset"\r\n\r\n{offset}\r\n'
    field='chunk' if action=='p_chunk_put' else 'poster'
    mime='application/octet-stream' if field=='chunk' else 'image/jpeg'
    raw=(fields+f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{field}"\r\nContent-Type: {mime}\r\n\r\n').encode()+data+f'\r\n--{boundary}--\r\n'.encode()
    conn=http.client.HTTPConnection("127.0.0.1",PORT,timeout=40)
    try:
        conn.request("POST","/api.php?a="+action,raw,{**BASE,**headers,"Content-Type":"multipart/form-data; boundary="+boundary})
        res=conn.getresponse()
        assert not res.getheader("Set-Cookie")
        assert "no-store" in res.getheader("Cache-Control","")
        return res.status,json.loads(res.read())
    finally: conn.close()
def auth(name):
    status,p=call("m_login",{"username":name,"password":"Disposable!123"})
    assert status==200,(name,status,p)
    return {"Authorization":"Bearer "+p["access_token"],"X-Mayuric-Account":p["account_id"],"X-Posts-Account":p["account_id"]}
class PostsHTTP(unittest.TestCase):
    def test_native_posts_contract(self):
        owner=auth("e2e_owner")
        self.assertEqual(call("m_feed_status",headers=owner),(200,{"enabled":True}))
        self.assertEqual(call("p_config",headers=owner)[0],200)
        subprocess.run(["php","tests/native-posts-fixture.php"],check=True)
        follower=auth("e2e_follower")
        outsider=auth("e2e_outsider")
        blocked=auth("e2e_blocked")
        self.assertTrue(call("p_config",headers=follower)[1]["enabled"])
        status,first=call("p_feed",headers=follower)
        self.assertEqual(status,200)
        self.assertEqual(len(first["items"]),12)
        self.assertTrue(first["cursor"])
        from urllib.parse import quote
        status,second=call("p_feed",headers=follower,query="&cursor="+quote(first["cursor"]))
        self.assertEqual(status,200)
        self.assertEqual(len(second["items"]),2)
        self.assertFalse({p["pk"] for p in first["items"]}&{p["pk"] for p in second["items"]})
        self.assertEqual(call("p_get",headers=outsider,query="&pk="+PK)[0],404)
        self.assertEqual(call("p_get",headers=blocked,query="&pk="+PK)[0],404)
        media="&pk="+PK+"&pos=0&v=thumb&account="
        status,jpeg=call("p_media",headers=follower,query=media+follower["X-Mayuric-Account"])
        self.assertEqual(status,200)
        self.assertTrue(jpeg.startswith(b"\xff\xd8"))
        video='&pk=Native00001&pos=0&v=feed&account='
        status,bytes_=call('p_media',headers=follower,query=video+follower['X-Mayuric-Account'])
        self.assertEqual(status,200)
        self.assertEqual(bytes_,b'native-video-authorization-fixture')
        self.assertEqual(call('p_media',headers=outsider,query=video+outsider['X-Mayuric-Account'])[0],404)
        self.assertEqual(call('p_media',headers=follower,query=media.replace('v=thumb','v=feed')+follower['X-Mayuric-Account'])[0],404)
        self.assertEqual(call("p_media",headers=outsider,query=media+outsider["X-Mayuric-Account"])[0],404)
        self.assertEqual(call("p_media",headers=follower,query=media+owner["X-Mayuric-Account"])[0],409)
        self.assertEqual(call("p_react",{"pk":PK,"emoji":1},follower)[0],200)
        self.assertEqual(call("p_react",{"pk":PK,"emoji":1},follower)[1]["like_c"],1)
        self.assertEqual(call("p_react",{"pk":PK,"emoji":0},follower)[1]["like_c"],0)
        root={"pk":PK,"body":"Native root","client_key":"1"*32,"parent":0}
        self.assertEqual(call("p_cmt_add",root,follower)[0],200)
        self.assertEqual(call("p_cmt_add",root,follower)[0],200)
        status,comments=call("p_cmt_list",headers=follower,query="&pk="+PK+"&parent=0")
        self.assertEqual(status,200)
        self.assertEqual(len(comments["items"]),1)
        cid=str(comments["items"][0]["id"])
        reply={"pk":PK,"body":"Native reply","client_key":"2"*32,"parent":cid}
        self.assertEqual(call("p_cmt_add",reply,owner)[0],200)
        status,replies=call("p_cmt_list",headers=follower,query="&pk="+PK+"&parent="+cid)
        self.assertEqual(status,200)
        self.assertEqual(len(replies["items"]),1)
        self.assertEqual(replies["items"][0]["body"],"Native reply")
        self.assertEqual(call("p_cmt_add",{**reply,"body":"Changed"},owner)[0],409)
        status,profile=call("profile",headers=follower,query="&u=e2e_owner")
        self.assertEqual(status,200)
        self.assertEqual(int(profile["rel"]),2)
        self.assertEqual(call("follow",{"id":int(owner["X-Mayuric-Account"]),"on":False},follower)[0],200)
        self.assertEqual(call("p_media",headers=follower,query=media+follower["X-Mayuric-Account"])[0],404)
        status,state=call("follow",{"id":int(owner["X-Mayuric-Account"]),"on":True},follower)
        self.assertEqual(status,200)
        self.assertEqual(int(state["rel"]),1)
        self.assertEqual(call("p_media",headers=follower,query=media+follower["X-Mayuric-Account"])[0],404)
        self.assertEqual(call("p_media",headers=follower,query=video+follower["X-Mayuric-Account"])[0],404)
        # Multipart upload receipt: identical bytes reuse token; a different user cannot consume it.
        image=Path(os.environ["MV_NATIVE_FIXTURE_DIR"],"a"*32+".jpg").read_bytes()
        attempt="3"*32
        self.assertEqual(call("p_up",headers=owner,multipart=(attempt,image)),(200,{"token":attempt}))
        self.assertEqual(call("p_up",headers=owner,multipart=(attempt,image)),(200,{"token":attempt}))
        self.assertEqual(call("p_up",headers=outsider,multipart=(attempt,image))[0],409)
        self.assertEqual(call("p_up",headers=owner,multipart=("4"*32,b"not an image"))[0],415)
        publish={"client_key":"5"*32,"caption":"Native image publish","audience":1,"token":attempt}
        self.assertEqual(call("p_publish_status",headers=owner,query="&client_key="+publish["client_key"])[1]["state"],"missing")
        self.assertEqual(call("p_create",publish,outsider)[0],409)
        status,first_publish=call("p_create",publish,owner)
        self.assertEqual(status,200)
        self.assertEqual(call("p_create",publish,owner)[1]["pk"],first_publish["pk"])
        status,confirmed=call("p_publish_status",headers=owner,query="&client_key="+publish["client_key"])
        self.assertEqual(status,200)
        self.assertTrue(confirmed["committed"])
        self.assertEqual(confirmed["pk"],first_publish["pk"])
        self.assertEqual(call("p_publish_status",headers=outsider,query="&client_key="+publish["client_key"])[1]["state"],"missing")
        text={"client_key":"6"*32,"caption":"Native text publish","audience":1,"token":""}
        self.assertEqual(call("p_create",text,owner)[0],200)
        cancelled={"client_key":"7"*32,"caption":"Cancelled fixture","audience":1,"token":""}
        self.assertEqual(call("p_publish_cancel",{"client_key":cancelled["client_key"]},owner)[1]["state"],"cancelled")
        self.assertEqual(call("p_create",cancelled,owner)[0],409)
        cfg=call("p_config",headers=owner)[1]
        self.assertTrue(cfg["native_gallery"])
        size=cfg["chunk_bytes"]
        self.assertGreaterEqual(size,65536)
        video_bytes=Path(os.environ["MV_NATIVE_VIDEO_FIXTURE"]).read_bytes()
        token="8"*32
        self.assertEqual(call("p_chunk_status",headers=owner,query="&token="+token)[0],404)
        self.assertEqual(call("p_chunk_start",{"token":token,"total":len(video_bytes)},owner)[0],200)
        self.assertEqual(call("p_chunk_start",{"token":token,"total":len(video_bytes)},outsider)[0],404)
        self.assertEqual(call("p_chunk_status",headers=outsider,query="&token="+token)[0],404)
        self.assertEqual(chunk_form("p_chunk_finish",token,image,owner)[0],409)
        self.assertEqual(chunk_form("p_chunk_put",token,b"x",owner,1)[0],409)
        first_chunk=video_bytes[:size]
        self.assertEqual(chunk_form("p_chunk_put",token,first_chunk,owner,0)[1]["received"],len(first_chunk))
        self.assertEqual(chunk_form("p_chunk_put",token,first_chunk,owner,0)[1]["received"],len(first_chunk))
        different=bytes([first_chunk[0]^1])+first_chunk[1:]
        self.assertEqual(chunk_form("p_chunk_put",token,different,owner,0)[0],409)
        received=call("p_chunk_status",headers=owner,query="&token="+token)[1]["received"]
        self.assertEqual(received,len(first_chunk))
        while received<len(video_bytes):
            status,ack=chunk_form("p_chunk_put",token,video_bytes[received:received+size],owner,received)
            self.assertEqual(status,200);received=ack["received"]
        self.assertEqual(chunk_form("p_chunk_finish",token,image,owner),(200,{"token":token}))
        self.assertEqual(chunk_form("p_chunk_finish",token,image,owner),(200,{"token":token}))
        self.assertTrue(call("p_chunk_status",headers=owner,query="&token="+token)[1]["completed"])
        second_image="9"*32
        self.assertEqual(call("p_up",headers=owner,multipart=(second_image,image))[0],200)
        payload={"client_key":"a"*32,"caption":"Native mixed carousel","audience":1,"tokens":second_image+","+token}
        self.assertEqual(call("p_create",{**payload,"tokens":token+","+token},owner)[0],400)
        status,published=call("p_create",payload,owner)
        self.assertEqual(status,200)
        card=call("p_get",headers=owner,query="&pk="+published["pk"])[1]
        self.assertEqual([int(x["kind"]) for x in card["media"]],[0,1])
        self.assertEqual(call("p_create",payload,owner)[1]["pk"],published["pk"])
        cancelled_token="b"*32
        self.assertEqual(call("p_chunk_start",{"token":cancelled_token,"total":len(video_bytes)},owner)[0],200)
        self.assertEqual(call("p_chunk_cancel",{"token":cancelled_token},outsider)[0],200)
        self.assertEqual(call("p_chunk_status",headers=owner,query="&token="+cancelled_token)[0],200)
        self.assertEqual(call("p_chunk_cancel",{"token":cancelled_token},owner)[0],200)
        self.assertEqual(call("p_chunk_status",headers=owner,query="&token="+cancelled_token)[0],404)
if __name__=="__main__": unittest.main(verbosity=2)
