"""Tests for Festival Posters: auto-seeding (one template per style for each festival), Super Admin & Business Admin APIs, rendering, and WhatsApp integration."""

import io
from datetime import date, timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from PIL import Image
from rest_framework.test import APIClient

from apps.messaging.models import MessageTemplate
from apps.posters.catalog import FESTIVAL_DEFINITIONS, OFFER_TEMPLATE_DEFINITIONS, STYLE_DEFINITIONS
from apps.posters.models import Festival, FestivalPoster, PosterBrandSettings, PosterTemplate

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def media_root(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path


@pytest.fixture
def super_client():
    user = get_user_model().objects.create_superuser(email="super@sharp.test", password="Kirana#2026secure")
    c = APIClient()
    c.force_authenticate(user)
    return c


def _png_file(name="logo.png"):
    buf = io.BytesIO()
    Image.new("RGBA", (120, 120), (176, 22, 29, 255)).save(buf, "PNG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")


def test_auto_creates_every_festival_poster_and_10_templates_for_business(make_org, client_for):
    ns = make_org("Patil Supermart")
    ns.org.phone = "+91 98765 43210"
    ns.org.address = "MG Road, Pune"
    ns.org.save()

    c = client_for(ns.owner, ns.org)
    fests_res = c.get("/api/v1/posters/festivals/")
    assert fests_res.status_code == 200
    fests = fests_res.json()
    assert len(fests) == len(FESTIVAL_DEFINITIONS)
    assert all(f["template_count"] == len(STYLE_DEFINITIONS) for f in fests)

    # Every festival has one template per style plus universal offer templates
    diwali = next(f for f in fests if f["slug"] == "diwali")
    tpls_res = c.get(f"/api/v1/posters/templates/?festival={diwali['id']}")
    assert tpls_res.status_code == 200
    tpls = tpls_res.json()
    assert len(tpls) == len(STYLE_DEFINITIONS) + len(OFFER_TEMPLATE_DEFINITIONS)
    fest_tpls = [t for t in tpls if t["festival"] == diwali["id"]]
    offer_tpls = [t for t in tpls if t["festival"] is None]
    assert len(fest_tpls) == len(STYLE_DEFINITIONS)
    assert len(offer_tpls) == len(OFFER_TEMPLATE_DEFINITIONS)
    assert {t["style_variant"] for t in fest_tpls} == {s["variant"] for s in STYLE_DEFINITIONS}

    # Opening /posters/items/ automatically creates a branded poster for every festival
    posters_res = c.get("/api/v1/posters/items/")
    assert posters_res.status_code == 200
    posters = posters_res.json()
    assert len(posters) == len(FESTIVAL_DEFINITIONS)
    assert all(p["brand_name"] == "Patil Supermart" for p in posters)
    assert all(p["is_auto_created"] is True for p in posters)
    assert any(p["phone"] == "+91 98765 43210" for p in posters)


def test_super_admin_festival_posters_and_business_switch(make_org, super_client):
    ns = make_org("Deshmukh Kirana")

    # Super Admin gets auto-created Sharp ERP branded posters for every festival
    res = super_client.get("/api/v1/platform/posters/items/")
    assert res.status_code == 200
    items = res.json()
    assert len(items) == len(FESTIVAL_DEFINITIONS)
    assert all(p["brand_name"] == "Sharp ERP" for p in items)

    # Super Admin can also auto-generate & preview for any business on the platform
    org_res = super_client.get(f"/api/v1/platform/posters/items/?organization_id={ns.org.pk}")
    assert org_res.status_code == 200
    org_items = org_res.json()
    assert len(org_items) == len(FESTIVAL_DEFINITIONS)
    assert all(p["brand_name"] == "Deshmukh Kirana" for p in org_items)


def test_permissions_and_cross_tenant_isolation(make_org, add_member, client_for):
    org_a = make_org("Shop A")
    org_b = make_org("Shop B")
    cashier = add_member(org_a, "cashier", stores=[org_a.store]).user
    manager = add_member(org_a, "store_manager", stores=[org_a.store]).user

    # Cashier lacks whatsapp.manage
    assert client_for(cashier, org_a.org).get("/api/v1/posters/items/").status_code == 403
    # Store manager can access tenant posters, but never platform admin endpoints
    mgr_client = client_for(manager, org_a.org)
    assert mgr_client.get("/api/v1/posters/items/").status_code == 200
    assert mgr_client.get("/api/v1/platform/posters/items/").status_code == 403

    # Tenant isolation on detail mutations
    b_poster = client_for(org_b.owner, org_b.org).get("/api/v1/posters/items/").json()[0]
    assert client_for(org_a.owner, org_a.org).patch(
        f"/api/v1/posters/items/{b_poster['id']}/", {"headline": "Hacked"}, format="json"
    ).status_code in (403, 404)


def test_custom_festival_auto_gets_10_templates_and_poster(make_org, client_for):
    ns = make_org("Navjeevan Bazaar")
    c = client_for(ns.owner, ns.org)
    future = (date.today() + timedelta(days=20)).isoformat()

    r = c.post(
        "/api/v1/posters/festivals/",
        {
            "name": "Akshaya Tritiya",
            "name_hi": "अक्षय तृतीया",
            "name_mr": "अक्षय्य तृतीया",
            "category": "cultural",
            "festival_date": future,
            "motif_key": "kalash_coins",
            "default_greeting": "Auspicious savings for Akshaya Tritiya!",
            "default_offer_headline": "Gold Coin Lucky Draw",
            "default_offer_badge": "SHUBH OFFER",
        },
        format="json",
    )
    assert r.status_code == 201, r.json()
    fest_id = r.json()["id"]

    tpls = c.get(f"/api/v1/posters/templates/?festival={fest_id}").json()
    assert len(tpls) == len(STYLE_DEFINITIONS) + len(OFFER_TEMPLATE_DEFINITIONS)
    assert len([t for t in tpls if t["festival"] == fest_id]) == len(STYLE_DEFINITIONS)
    posters = c.get(f"/api/v1/posters/items/?festival={fest_id}").json()
    assert len(posters) == 1
    assert posters[0]["brand_name"] == "Navjeevan Bazaar"


def test_custom_template_creation_and_platform_publishing(make_org, client_for, super_client):
    ns = make_org("Gokul Stores")
    c = client_for(ns.owner, ns.org)

    # Platform admin creates a published premium template; businesses see it
    diwali = Festival.objects.filter(slug="diwali", is_system=True).first()
    if not diwali:
        super_client.get("/api/v1/platform/posters/festivals/")
        diwali = Festival.objects.get(slug="diwali", is_system=True)

    r_pub = super_client.post(
        "/api/v1/platform/posters/templates/",
        {
            "festival": str(diwali.pk),
            "name": "Platform Crimson Diamond",
            "style_variant": "minimal_arch",
            "default_headline": "Diwali Diamond Deals",
            "is_published": True,
            "design_tokens": {"bgStart": "#4c0519", "bgEnd": "#140208", "accent": "#fbbf24"},
        },
        format="json",
    )
    assert r_pub.status_code == 201, r_pub.json()
    pub_id = r_pub.json()["id"]

    # Business sees the published template + can create their own private custom template
    shop_tpls = c.get(f"/api/v1/posters/templates/?festival={diwali.pk}").json()
    assert any(t["id"] == pub_id for t in shop_tpls)

    r_priv = c.post(
        "/api/v1/posters/templates/",
        {
            "festival": str(diwali.pk),
            "name": "Gokul Gold Edition",
            "style_variant": "minimal_noir",
            "default_headline": "Gokul Diwali Dhamaka",
        },
        format="json",
    )
    assert r_priv.status_code == 201
    assert len(c.get(f"/api/v1/posters/templates/?festival={diwali.pk}").json()) == (
        len(STYLE_DEFINITIONS) + len(OFFER_TEMPLATE_DEFINITIONS) + 2
    )


def test_auto_generate_all_templates_and_brand_refresh(make_org, client_for):
    ns = make_org("Swastik Mart")
    c = client_for(ns.owner, ns.org)
    posters = c.get("/api/v1/posters/items/").json()
    diwali_poster = next(p for p in posters if p["festival_slug"] == "diwali")

    # Customize one poster so force-sync does not overwrite custom copy
    c.patch(
        f"/api/v1/posters/items/{diwali_poster['id']}/",
        {"headline": "Custom Diwali Greeting", "offer_badge": "VIP 40%"},
        format="json",
    )

    # Update brand settings and force sync
    c.patch(
        "/api/v1/posters/settings/",
        {"brand_name": "Swastik Mega Mart", "phone": "+91 99999 88888"},
        format="json",
    )
    gen = c.post(
        "/api/v1/posters/items/auto-generate/",
        {"festival": diwali_poster["festival"], "all_templates": True, "force": True},
        format="json",
    )
    assert gen.status_code == 200
    all_diwali = [p for p in gen.json()["results"] if p["festival_slug"] == "diwali"]
    assert len(all_diwali) == len(STYLE_DEFINITIONS)
    customized = next(p for p in all_diwali if p["id"] == diwali_poster["id"])
    assert customized["headline"] == "Custom Diwali Greeting"


def test_logo_upload_and_multiformat_download(make_org, client_for):
    ns = make_org("Anand Kirana")
    c = client_for(ns.owner, ns.org)
    poster = c.get("/api/v1/posters/items/").json()[0]

    r_logo = c.post(f"/api/v1/posters/items/{poster['id']}/logo/", {"image": _png_file()}, format="multipart")
    assert r_logo.status_code == 200 and r_logo.json()["has_logo"] is True
    assert c.get(f"/api/v1/posters/items/{poster['id']}/logo/").status_code == 200

    for ratio, expected_size in (("1:1", (1080, 1080)), ("9:16", (1080, 1920)), ("1.91:1", (1200, 628))):
        dl = c.get(f"/api/v1/posters/items/{poster['id']}/download/?aspect_ratio={ratio}&img_format=PNG")
        assert dl.status_code == 200
        assert dl["Content-Type"] == "image/png"
        im = Image.open(io.BytesIO(dl.content))
        assert im.size == expected_size


def test_attach_poster_to_whatsapp_template(make_org, client_for):
    ns = make_org("Kaveri Supermart")
    c = client_for(ns.owner, ns.org)
    poster = c.get("/api/v1/posters/items/").json()[0]

    res = c.post(
        f"/api/v1/posters/items/{poster['id']}/whatsapp-template/",
        {"template_name": "Diwali Poster Promo", "message": "Hi {name}! Big Diwali deals at {shop}!"},
        format="json",
    )
    assert res.status_code == 200, res.json()
    body = res.json()
    assert body["poster"]["status"] == "published"
    tpl = MessageTemplate.objects.get(pk=body["whatsapp_template"]["id"])
    assert tpl.header_type == "IMAGE" and bool(tpl.header_image)


def test_management_command_sync_festival_posters(make_org):
    ns = make_org("Command Shop")
    call_command("sync_festival_posters")
    assert PosterBrandSettings.objects.filter(scope="platform", organization__isnull=True).exists()
    assert FestivalPoster.objects.filter(scope="platform", organization__isnull=True).count() == len(FESTIVAL_DEFINITIONS)
    assert FestivalPoster.objects.filter(scope="organization", organization=ns.org).count() == len(FESTIVAL_DEFINITIONS)
    expected_system = len(FESTIVAL_DEFINITIONS) * len(STYLE_DEFINITIONS) + len(OFFER_TEMPLATE_DEFINITIONS)
    assert PosterTemplate.objects.filter(is_system=True).count() == expected_system


def test_minimal_templates_are_seeded_with_readable_colours():
    from apps.posters.catalog import MINIMAL_VARIANTS, contrast
    from apps.posters.services import ensure_catalog_seeded

    ensure_catalog_seeded()
    minimal = PosterTemplate.objects.filter(is_system=True, style_variant__in=MINIMAL_VARIANTS)
    expected_system = len(FESTIVAL_DEFINITIONS) * 4 + len(OFFER_TEMPLATE_DEFINITIONS)
    assert minimal.count() == expected_system == PosterTemplate.objects.filter(is_system=True).count()
    for tpl in minimal:
        t = tpl.design_tokens
        assert t["showSparkles"] is False
        assert contrast(t["text"], t["bgStart"]) >= 7, tpl.slug  # headline
        assert contrast(t["muted"], t["bgStart"]) >= 4.5, tpl.slug  # greeting, contact
        assert contrast(t["accent"], t["bgStart"]) >= 4.5, tpl.slug  # small caps labels, offer
        if tpl.style_variant == "minimal_arch":
            assert contrast(t["badgeBg"], t["surface"]) >= 4.5, tpl.slug  # emblem inside the arch


def test_retired_styles_move_to_designer_templates(make_org):
    """Migration 0003: posters made from the old ornate templates keep their text and move to a designer style."""
    from importlib import import_module

    from django.apps import apps as django_apps

    from apps.posters.services import ensure_catalog_seeded, get_or_create_brand_settings

    ns = make_org("Old Poster Shop")
    ensure_catalog_seeded()
    diwali = Festival.objects.get(slug="diwali", organization__isnull=True)
    old_tpl = PosterTemplate.objects.create(festival=diwali, slug="diwali-royal_heritage", name="Royal Heritage Arch", style_variant="royal_heritage",
                                            tier="signature", design_tokens={"dark": True}, is_system=True, is_published=True)
    mine = PosterTemplate.objects.create(organization=ns.org, festival=diwali, slug="my-deco", name="My Deco", style_variant="deco_luxe",
                                         tier="custom", design_tokens={"dark": True, "bgStart": "#111111"})
    get_or_create_brand_settings("organization", organization=ns.org)
    common = {"scope": "organization", "organization": ns.org, "festival": diwali, "brand_name": "Old Poster Shop"}
    p1 = FestivalPoster.objects.create(template=old_tpl, title="t", headline="My own words", custom_tokens={"styleVariant": "neon_aurora", "accent": "#123456"}, **common)
    p2 = FestivalPoster.objects.create(template=mine, title="t2", headline="Mine", **common)

    import_module("apps.posters.migrations.0003_retire_ornate_styles").forwards(django_apps, None)

    p1.refresh_from_db()
    p2.refresh_from_db()
    assert p1.template.style_variant == "minimal_arch" and p1.headline == "My own words"
    assert p1.custom_tokens == {"accent": "#123456"}  # the colour they picked stays, the retired style goes
    assert p2.template_id == mine.pk and p2.template.style_variant == "minimal_noir"
    assert p2.template.design_tokens["bgStart"] == "#111111"
    assert not PosterTemplate.objects.filter(pk=old_tpl.pk).exists()
    assert set(PosterTemplate.objects.values_list("style_variant", flat=True)) <= {"minimal_ivory", "minimal_noir", "minimal_arch", "minimal_colorfield"}


def test_custom_festival_gets_minimal_templates_too(make_org, client_for):
    ns = make_org("Pale Colours Store")
    c = client_for(ns.owner, ns.org)
    r = c.post(
        "/api/v1/posters/festivals/",
        {"name": "Lemon Day", "festival_date": str(date.today() + timedelta(days=20)), "accent_colors": ["#fde047", "#fef9c3", "#fef08a"],
         "motif_key": "kite_sun", "default_greeting": "Bright wishes!", "default_offer_headline": "Lemon offers", "default_offer_badge": "10% OFF"},
        format="json",
    )
    assert r.status_code == 201, r.json()
    tpls = c.get(f"/api/v1/posters/templates/?festival={r.json()['id']}").json()
    from apps.posters.catalog import contrast

    minimal = tpls
    assert {t["style_variant"] for t in minimal} == {"minimal_ivory", "minimal_noir", "minimal_arch", "minimal_colorfield"}
    for t in minimal:  # pale festival colours are made readable
        tok = t["design_tokens"]
        assert contrast(tok["accent"], tok["bgStart"]) >= 4.5 and contrast(tok["text"], tok["bgStart"]) >= 7, t["slug"]


def test_freeform_canva_design_roundtrip(make_org, client_for):
    """Canva freeform layer JSON persists on FestivalPoster across PATCH and GET."""
    ns = make_org("Canva Studio Shop")
    c = client_for(ns.owner, ns.org)
    poster = c.get("/api/v1/posters/items/").json()[0]
    assert poster["design"] == {}

    design_payload = {
        "version": 1,
        "width": 1080,
        "height": 1080,
        "background": {"type": "gradient", "from": "#140208", "to": "#4c0519", "angle": 135},
        "layers": [
            {
                "id": "l1",
                "kind": "text",
                "name": "Headline",
                "x": 120,
                "y": 240,
                "w": 840,
                "h": 120,
                "rotation": 0,
                "opacity": 1,
                "text": "Happy Diwali",
                "font": "Playfair Display",
                "fontSize": 72,
                "fontWeight": 700,
                "italic": False,
                "underline": False,
                "uppercase": False,
                "letterSpacing": 0,
                "lineHeight": 1.15,
                "align": "center",
                "color": "#f6c453",
            },
            {
                "id": "l2",
                "kind": "qr",
                "name": "Shop QR",
                "x": 860,
                "y": 860,
                "w": 140,
                "h": 140,
                "rotation": 0,
                "opacity": 1,
                "value": "https://sharperp.in/shop/canva",
                "fgColor": "#111827",
                "bgColor": "#ffffff",
                "radius": 12,
            },
        ],
    }

    res = c.patch(f"/api/v1/posters/items/{poster['id']}/", {"design": design_payload}, format="json")
    assert res.status_code == 200, res.json()
    assert res.json()["design"]["version"] == 1
    assert len(res.json()["design"]["layers"]) == 2
    assert res.json()["is_customized"] is True

    fetched = c.get(f"/api/v1/posters/items/{poster['id']}/").json()
    assert fetched["design"] == design_payload

    reset = c.patch(f"/api/v1/posters/items/{poster['id']}/", {"design": {}}, format="json")
    assert reset.status_code == 200
    assert reset.json()["design"] == {}
