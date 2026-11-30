"""Image banner headers: upload, sample handle for review, media upload when sending (reused), campaign send."""

import io
import json
from unittest import mock

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from apps.customers import services as customers
from apps.messaging import services
from apps.messaging.models import MessageTemplate

from .test_whatsapp import FakeResp, _api_on


@pytest.fixture(autouse=True)
def media_root(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    settings.META_APP_ID = "app77"


def _png(name="banner.png"):
    buf = io.BytesIO()
    Image.new("RGB", (40, 20), (200, 30, 30)).save(buf, "PNG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")


def _template(shop, c, **extra):
    r = c.post("/api/v1/whatsapp/templates/", {
        "name": "Diwali banner", "category": "MARKETING", "header_type": "IMAGE",
        "message": "Hi {name}, Diwali offers at {shop} this week!", **extra}, format="json")
    assert r.status_code == 201, r.json()
    return r.json()["id"]


def test_upload_banner_submit_and_send(shop, client_for):
    _api_on(shop, business_account_id="waba1")
    c = client_for(shop.owner, shop.org)
    tid = _template(shop, c)
    assert c.post(f"/api/v1/whatsapp/templates/{tid}/submit/").json()["error"]["code"] == "banner_missing"

    r = c.post(f"/api/v1/whatsapp/templates/{tid}/header-image/", {"image": _png()}, format="multipart")
    assert r.status_code == 200 and r.json()["has_header_image"] is True
    got = c.get(f"/api/v1/whatsapp/templates/{tid}/header-image/")
    assert got.status_code == 200 and got["Content-Type"] == "image/png"

    calls = []

    def fake(req, timeout=None):
        calls.append(req)
        if "/app77/uploads" in req.full_url:
            return FakeResp({"id": "upload:SESSION"})
        if req.full_url.endswith("/upload:SESSION"):
            assert req.headers["File_offset"] == "0" and req.data.startswith(b"\x89PNG")
            return FakeResp({"h": "4::HANDLE"})
        if req.full_url.endswith("/message_templates"):
            return FakeResp({"id": "t9", "status": "PENDING"})
        raise AssertionError(req.full_url)

    with mock.patch("urllib.request.urlopen", side_effect=fake):
        r = c.post(f"/api/v1/whatsapp/templates/{tid}/submit/")
    assert r.status_code == 200, r.json()
    header = json.loads(calls[-1].data)["components"][0]
    assert header == {"type": "HEADER", "format": "IMAGE", "example": {"header_handle": ["4::HANDLE"]}}

    # approved -> campaign: banner uploaded to WhatsApp once, then reused for every customer
    MessageTemplate.objects.filter(pk=tid).update(meta_status="APPROVED", template_name="diwali_banner")
    for i in range(2):
        customers.create_customer(shop.ctx, {"name": f"C{i}", "phone": f"900000007{i}", "consent_whatsapp": True})
    tpl = MessageTemplate.objects.get(pk=tid)
    campaign = services.create_campaign(shop.ctx, {"name": "Diwali", "audience": "all", "message": "x", "template": tpl})
    sent = []

    def fake_send(req, timeout=None):
        if req.full_url.endswith("/123/media"):
            assert b'name="messaging_product"' in req.data and b"\x89PNG" in req.data
            return FakeResp({"id": "MEDIA1"})
        sent.append(json.loads(req.data))
        return FakeResp({"messages": [{"id": f"wamid.{len(sent)}"}]})

    with mock.patch("urllib.request.urlopen", side_effect=fake_send) as m:
        assert services.send_batch(shop.ctx, campaign)["sent"] == 2
    assert sum(1 for call in m.call_args_list if call[0][0].full_url.endswith("/media")) == 1
    head = sent[0]["template"]["components"][0]
    assert head == {"type": "header", "parameters": [{"type": "image", "image": {"id": "MEDIA1"}}]}
    assert campaign.recipients.first().message.startswith("[Banner image]")


def test_banner_rules(shop, client_for):
    c = client_for(shop.owner, shop.org)
    tid = _template(shop, c)
    bad = SimpleUploadedFile("x.png", b"not an image", content_type="image/png")
    assert c.post(f"/api/v1/whatsapp/templates/{tid}/header-image/", {"image": bad}, format="multipart").status_code == 400
    gif = io.BytesIO()
    Image.new("RGB", (4, 4)).save(gif, "GIF")
    r = c.post(f"/api/v1/whatsapp/templates/{tid}/header-image/",
               {"image": SimpleUploadedFile("a.gif", gif.getvalue(), content_type="image/gif")}, format="multipart")
    assert r.status_code == 400


def test_sending_without_banner_explains(shop):
    _api_on(shop)
    tpl = MessageTemplate.objects.create(organization=shop.org, name="B", message="Hi {name} there today",
                                         header_type="IMAGE", meta_status="APPROVED", template_name="b")
    with pytest.raises(services.ServiceError) as e:
        services.header_media_id(services.get_settings(shop.org), tpl)
    assert e.value.get_codes() == "banner_missing"
