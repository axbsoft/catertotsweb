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
def test_the_passcode_opens_the_back_end(api, auth):
    assert api.get("/api/admin/me", headers=auth).status_code == 200


def test_a_wrong_passcode_is_refused(api):
    for wrong in ["nope", "", "TEST-PASSCODE", "test-passcode "]:
        assert api.post("/api/admin/login", json={"passcode": wrong}).status_code == 401, wrong


def test_repeated_bad_passcodes_are_slowed_down(api):
    codes = [api.post("/api/admin/login", json={"passcode": "bad"}).status_code for _ in range(10)]
    assert codes[:8] == [401] * 8 and codes[-1] == 429
    # Even the right passcode has to wait once the limit is reached.
    assert api.post("/api/admin/login", json={"passcode": "test-passcode"}).status_code == 429


def test_the_back_end_opens_without_a_database_but_saves_nothing(api, monkeypatch):
    import server
    monkeypatch.setattr(server, "db", None)
    monkeypatch.setattr(server, "_guesses", {})
    assert api.post("/api/admin/login", json={"passcode": "wrong"}).status_code == 401
    r = api.post("/api/admin/login", json={"passcode": "test-passcode"})
    assert r.status_code == 200 and r.json()["database"] is False
    auth = {"Authorization": f"Bearer {r.json()['token']}"}
    assert api.get("/api/admin/me", headers=auth).json() == {"ok": True, "database": False}
    # Looking is allowed; saving says plainly why it can't.
    r = api.put("/api/admin/content/menu", headers=auth, json={"data": MENU, "version": 0})
    assert r.status_code == 503 and "MONGO_URL" in r.json()["detail"]
    assert api.get("/api/admin/inbox", headers=auth).status_code == 503
    # Wrong guesses are still limited.
    codes = [api.post("/api/admin/login", json={"passcode": "bad"}).status_code for _ in range(10)]
    assert codes[:8] == [401] * 8 and codes[-1] == 429


def test_every_staff_route_needs_a_session(api):
    for method, path in [("get", "/api/admin/me"), ("get", "/api/admin/inbox"), ("get", "/api/admin/posts"),
                         ("put", "/api/admin/content/menu"), ("post", "/api/admin/media"),
                         ("post", "/api/admin/posts"), ("delete", "/api/admin/posts/000000000000000000000000"),
                         ("delete", "/api/admin/inbox/000000000000000000000000")]:
        assert getattr(api, method)(path).status_code == 401, path
    assert api.get("/api/admin/me", headers={"Authorization": "Bearer forged.token"}).status_code == 401


def test_changing_the_passcode_signs_everyone_out(api, auth, monkeypatch):
    import hashlib
    import server
    monkeypatch.setattr(server, "SIGNING_KEY", hashlib.sha256(b"a different passcode").digest())
    assert api.get("/api/admin/me", headers=auth).status_code == 401


# ---- content -------------------------------------------------------------
def test_menu_round_trip_and_edit_conflict(api, auth):
    assert api.get("/api/content/menu").status_code == 404           # nothing saved → site uses built-in menu
    r = api.put("/api/admin/content/menu", headers=auth, json={"data": MENU, "version": 0})
    assert r.status_code == 200 and r.json()["version"] == 1
    assert api.get("/api/content/menu").json()["data"]["categories"][0]["items"][0]["name"] == "Tetrazzini"
    # A second editor still holding version 0 must not overwrite the first save.
    assert api.put("/api/admin/content/menu", headers=auth, json={"data": MENU, "version": 0}).status_code == 409
    assert api.put("/api/admin/content/menu", headers=auth, json={"data": MENU, "version": 1}).json()["version"] == 2


def test_emergency_meal_details_round_trip(api, auth):
    meal = {"enabled": True, "price": 9.5, "vegetarian_option": "Mac & Cheese", "non_vegetarian_option": "Chicken Caesar Salad",
            "ordering_window": "Order by 11:30pm the night before.", "note": ""}
    assert api.put("/api/admin/content/emergency", headers=auth, json={"data": meal, "version": 0}).status_code == 200
    assert api.get("/api/content/emergency").json()["data"]["price"] == 9.5
    # The order pages the site once had are gone.
    assert api.get("/api/content/order_pages").status_code == 404


def test_home_notice_can_be_changed_hidden_and_only_links_safely(api, auth):
    assert api.get("/api/content/notice").status_code == 404          # nothing saved → the built-in notice shows
    notice = {"enabled": True, "title": "Closed for winter break", "text": "Back on January 5.", "link_label": "Read more", "link_url": "/news/winter-break"}
    assert api.put("/api/admin/content/notice", headers=auth, json={"data": notice, "version": 0}).status_code == 200
    assert api.get("/api/content/notice").json()["data"]["title"] == "Closed for winter break"
    hidden = {**notice, "enabled": False}
    assert api.put("/api/admin/content/notice", headers=auth, json={"data": hidden, "version": 1}).json()["data"]["enabled"] is False
    for bad in ["javascript:alert(1)", "http://insecure.example", "//evil.example", "/\\evil.example", "data:text/html,x", "/news page"]:
        r = api.put("/api/admin/content/notice", headers=auth, json={"data": {**notice, "link_url": bad}, "version": 2})
        assert r.status_code == 422, bad
    assert api.put("/api/admin/content/notice", headers=auth, json={"data": {**notice, "link_url": "https://catertots.com/news"}, "version": 2}).status_code == 200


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


# ---- contact form and inbox ----------------------------------------------
def test_messages_reach_the_inbox(api, auth):
    c = api.post("/api/contact", json={"name": "Dana", "email": "dana@example.org", "message": "Hello", "audience": "school"})
    assert c.status_code == 200 and c.json()["success"] is True
    box = api.get("/api/admin/inbox", headers=auth).json()
    assert len(box) == 1 and box[0]["name"] == "Dana" and box[0]["handled"] is False
    api.patch(f"/api/admin/inbox/{box[0]['id']}", headers=auth, json={"handled": True})
    assert api.get("/api/admin/inbox", headers=auth).json()[0]["handled"] is True
    assert api.delete(f"/api/admin/inbox/{box[0]['id']}", headers=auth).status_code == 200
    assert api.get("/api/admin/inbox", headers=auth).json() == []


def test_bots_are_dropped_and_the_site_takes_no_orders(api, auth):
    # Honeypot filled: accepted politely, stored nowhere.
    assert api.post("/api/contact", json={"name": "Bot", "email": "b@b.co", "message": "spam", "company": "ACME"}).status_code == 200
    assert api.get("/api/admin/inbox", headers=auth).json() == []
    # Ordering is in the app; nothing on this site accepts an order.
    for kind in ["emergency", "family_tray", "birthday"]:
        assert api.post(f"/api/requests/{kind}", json={"name": "Pat", "school": "JUB", "phone": "1"}).status_code == 404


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
