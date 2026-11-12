"""The staff back end and the public content API, against an in-memory database."""
import base64
import io

MENU = {"categories": [{"id": "hot-entrees", "name": "Hot Entrees", "badge": "Warm",
                        "items": [{"name": "Tetrazzini", "desc": "Creamy.", "diet": "Kid Favorite", "img": "/menu/tetrazzini.webp"}]}]}


def png_data_url(size=(2400, 1200)):
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", size, (47, 143, 79)).save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


# ---- sign-in -------------------------------------------------------------
def test_first_sign_in_creates_the_administrator(api, auth):
    me = api.get("/api/admin/me", headers=auth).json()
    assert me["email"] == "owner@example.org" and me["role"] == "admin"


def test_wrong_password_is_refused(api):
    assert api.post("/api/admin/login", json={"email": "owner@example.org", "password": "nope"}).status_code == 401


def test_env_password_only_works_while_there_are_no_accounts(api, auth):
    # Change the password; the one in the host's settings must stop working.
    r = api.post("/api/admin/password", headers=auth, json={"current": "first-run-password", "new": "a-much-better-one"})
    assert r.status_code == 200
    assert api.post("/api/admin/login", json={"email": "owner@example.org", "password": "first-run-password"}).status_code == 401
    assert api.post("/api/admin/login", json={"email": "owner@example.org", "password": "a-much-better-one"}).status_code == 200


def test_repeated_bad_sign_ins_are_slowed_down(api):
    codes = [api.post("/api/admin/login", json={"email": "x@example.org", "password": "bad"}).status_code for _ in range(10)]
    assert codes[:8] == [401] * 8 and codes[-1] == 429


def test_every_staff_route_needs_a_session(api):
    for method, path in [("get", "/api/admin/me"), ("get", "/api/admin/inbox"), ("get", "/api/admin/posts"),
                         ("get", "/api/admin/users"), ("put", "/api/admin/content/menu"), ("post", "/api/admin/media"),
                         ("post", "/api/admin/posts"), ("delete", "/api/admin/posts/000000000000000000000000")]:
        assert getattr(api, method)(path).status_code == 401, path
    assert api.get("/api/admin/me", headers={"Authorization": "Bearer forged.token"}).status_code == 401


def test_editors_cannot_manage_staff(api, auth):
    r = api.post("/api/admin/users", headers=auth, json={"email": "cook@example.org", "name": "Cook", "role": "editor", "password": "long-enough-pw"})
    assert r.status_code == 200
    editor = {"Authorization": "Bearer " + api.post("/api/admin/login", json={"email": "cook@example.org", "password": "long-enough-pw"}).json()["token"]}
    assert api.get("/api/admin/users", headers=editor).status_code == 403
    assert api.put("/api/admin/content/menu", headers=editor, json={"data": MENU, "version": 0}).status_code == 200  # but can edit content
    # A removed account's session stops working immediately.
    assert api.delete(f"/api/admin/users/{r.json()['id']}", headers=auth).status_code == 200
    assert api.get("/api/admin/me", headers=editor).status_code == 401


# ---- content -------------------------------------------------------------
def test_menu_round_trip_and_edit_conflict(api, auth):
    assert api.get("/api/content/menu").status_code == 404           # nothing saved → site uses built-in menu
    r = api.put("/api/admin/content/menu", headers=auth, json={"data": MENU, "version": 0})
    assert r.status_code == 200 and r.json()["version"] == 1
    assert api.get("/api/content/menu").json()["data"]["categories"][0]["items"][0]["name"] == "Tetrazzini"
    # A second editor still holding version 0 must not overwrite the first save.
    assert api.put("/api/admin/content/menu", headers=auth, json={"data": MENU, "version": 0}).status_code == 409
    assert api.put("/api/admin/content/menu", headers=auth, json={"data": MENU, "version": 1}).json()["version"] == 2


def test_malformed_content_is_rejected(api, auth):
    assert api.put("/api/admin/content/menu", headers=auth, json={"data": {"categories": [{"id": "Bad Id!", "name": "x"}]}, "version": 0}).status_code == 422
    assert api.put("/api/admin/content/nope", headers=auth, json={"data": {}, "version": 0}).status_code == 404
    assert api.get("/api/content/users").status_code == 404


# ---- news ----------------------------------------------------------------
def test_drafts_stay_private_and_slugs_stay_unique(api, auth):
    a = api.post("/api/admin/posts", headers=auth, json={"title": "Welcome Back!", "body": "Hello", "published": True}).json()
    b = api.post("/api/admin/posts", headers=auth, json={"title": "Welcome Back!", "body": "Draft"}).json()
    assert a["slug"] == "welcome-back" and b["slug"] == "welcome-back-2"
    assert [p["slug"] for p in api.get("/api/posts").json()["posts"]] == ["welcome-back"]
    assert api.get("/api/posts/welcome-back-2").status_code == 404   # draft
    assert "body" not in api.get("/api/posts").json()["posts"][0]    # list is light
    assert api.get("/api/posts/welcome-back").json()["body"] == "Hello"
    api.put(f"/api/admin/posts/{b['id']}", headers=auth, json={"title": "Welcome Back!", "slug": "welcome-back-2", "body": "Now live", "published": True})
    assert api.get("/api/posts/welcome-back-2").json()["body"] == "Now live"
    assert api.delete(f"/api/admin/posts/{a['id']}", headers=auth).status_code == 200
    assert api.get("/api/posts/welcome-back").status_code == 404


# ---- images --------------------------------------------------------------
def test_upload_is_re_encoded_shrunk_and_served(api, auth):
    r = api.post("/api/admin/media", headers=auth, json={"data_url": png_data_url(), "name": "big.png"})
    assert r.status_code == 200, r.text
    assert r.json()["width"] == 1600 and r.json()["height"] == 800   # capped at 1600 on the long side
    img = api.get(r.json()["url"])
    assert img.status_code == 200 and img.headers["content-type"] == "image/webp" and img.content[:4] == b"RIFF"
    assert "immutable" in img.headers["cache-control"]


def test_non_images_are_refused(api, auth):
    bad = "data:image/png;base64," + base64.b64encode(b"<script>alert(1)</script>").decode()
    assert api.post("/api/admin/media", headers=auth, json={"data_url": bad}).status_code == 400
    assert api.post("/api/admin/media", headers=auth, json={"data_url": "data:text/html;base64,PGI+"}).status_code == 400


# ---- forms and inbox -----------------------------------------------------
def test_forms_reach_the_inbox(api, auth):
    c = api.post("/api/contact", json={"name": "Dana", "email": "dana@example.org", "message": "Hello", "audience": "school"})
    assert c.status_code == 200 and c.json()["success"] is True
    o = api.post("/api/requests/emergency", json={"name": "Pat", "phone": "714-555-0100", "school": "Heritage Oak", "service_date": "2026-11-13",
                                                    "details": {"Child": "Sam", "Lunch pack": "Vegetarian"}, "estimated_total": 9})
    assert o.status_code == 200
    box = api.get("/api/admin/inbox", headers=auth).json()
    assert {i["kind"] for i in box} == {"contact", "emergency"} and all(i["handled"] is False for i in box)
    api.patch(f"/api/admin/inbox/{box[0]['id']}", headers=auth, json={"handled": True})
    assert sum(i["handled"] for i in api.get("/api/admin/inbox", headers=auth).json()) == 1


def test_bots_and_unreachable_requests(api, auth):
    # Honeypot filled: accepted politely, stored nowhere.
    assert api.post("/api/contact", json={"name": "Bot", "email": "b@b.co", "message": "spam", "company": "ACME"}).status_code == 200
    assert api.get("/api/admin/inbox", headers=auth).json() == []
    # An order we could never confirm (no email, no phone) is refused.
    assert api.post("/api/requests/birthday", json={"name": "Pat", "school": "JUB"}).status_code == 400
    assert api.post("/api/requests/anything", json={"name": "Pat", "school": "JUB", "phone": "1"}).status_code == 404


def test_form_flooding_is_slowed_down(api):
    body = {"name": "Dana", "email": "dana@example.org", "message": "Hello"}
    codes = [api.post("/api/contact", json=body).status_code for _ in range(10)]
    assert codes[:8] == [200] * 8 and codes[-1] == 429


def test_routes_answer_with_or_without_the_api_prefix(api):
    assert api.get("/api/health").status_code == 200 and api.get("/health").status_code == 200


def test_old_posts_show_until_staff_take_over_the_news(api, auth):
    # Nothing done yet: the site is told to keep showing the carried-over posts.
    assert api.get("/api/posts").json() == {"started": False, "posts": []}
    seed = [{"title": "Simple Lunch Ideas", "slug": "simple-lunch-ideas-for-kids", "body": "…", "date": "2020-02-14", "published": True}]
    assert api.post("/api/admin/posts/import", headers=auth, json={"posts": seed}).json() == {"added": 1}
    assert api.post("/api/admin/posts/import", headers=auth, json={"posts": seed}).json() == {"added": 0}   # no duplicates
    listing = api.get("/api/admin/posts", headers=auth).json()
    assert listing["started"] is True and len(listing["posts"]) == 1
    # Deleting the last post must leave the news empty, not resurrect the old posts.
    api.delete(f"/api/admin/posts/{listing['posts'][0]['id']}", headers=auth)
    assert api.get("/api/posts").json() == {"started": True, "posts": []}
