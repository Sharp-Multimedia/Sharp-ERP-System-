"""Campaign audience from an imported CSV/Excel contact list."""

import io

from django.core.files.uploadedfile import SimpleUploadedFile
from openpyxl import Workbook

from apps.customers import services as customers
from apps.customers.models import Customer
from apps.messaging.contacts_import import normalize
from apps.messaging.models import CampaignRecipient

CSV = (
    "Name,Mobile Number\n"
    "Asha,98765 43210\n"
    "Ravi,+91-9123456780\n"
    "Asha again,9876543210\n"      # duplicate
    "Bad,12345\n"                  # invalid
    "Optout,9000000081\n"
    "Old customer,09000000082\n"   # leading 0
)


def _csv(text=CSV, name="contacts.csv"):
    return SimpleUploadedFile(name, text.encode(), content_type="text/csv")


def test_normalize():
    assert normalize("98765 43210") == "+919876543210"
    assert normalize("+91 98765-43210") == "+919876543210"
    assert normalize("09876543210") == "+919876543210"
    assert normalize("+44 7911 123456") == "+447911123456"
    assert normalize("12345") is None and normalize("1234567890") is None


def test_preview_cleans_the_list(shop, client_for):
    r = client_for(shop.owner, shop.org).post("/api/v1/whatsapp/campaigns/import-contacts/", {"file": _csv()}, format="multipart")
    assert r.status_code == 200, r.json()
    body = r.json()
    assert [c["phone"] for c in body["contacts"]] == ["+919876543210", "+919123456780", "+919000000081", "+919000000082"]
    assert body["duplicates"] == 1 and body["invalid_count"] == 1 and body["invalid"][0]["row"] == 5
    assert body["phone_column"] == "mobile number" and body["name_column"] == "name"


def test_excel_numbers_and_missing_phone_column(shop, client_for):
    wb = Workbook()
    ws = wb.active
    ws.append(["Customer Name", "WhatsApp"])
    ws.append(["Meera", 9988776655])  # Excel keeps it as a number
    buf = io.BytesIO()
    wb.save(buf)
    c = client_for(shop.owner, shop.org)
    r = c.post("/api/v1/whatsapp/campaigns/import-contacts/",
               {"file": SimpleUploadedFile("list.xlsx", buf.getvalue())}, format="multipart")
    assert r.json()["contacts"] == [{"name": "Meera", "phone": "+919988776655"}]
    r = c.post("/api/v1/whatsapp/campaigns/import-contacts/", {"file": _csv("Name,City\nA,Pune\n")}, format="multipart")
    assert r.status_code == 400 and r.json()["error"]["code"] == "no_phone_column"


def test_campaign_from_imported_contacts(shop, client_for):
    # opted out earlier (STOP) -> skipped; known customer who never answered -> consent now confirmed
    stopped = customers.create_customer(shop.ctx, {"name": "Optout", "phone": "9000000081", "consent_whatsapp": True})
    Customer.objects.filter(pk=stopped.pk).update(consent_whatsapp=False)
    known = customers.create_customer(shop.ctx, {"name": "Old customer", "phone": "9000000082"})
    c = client_for(shop.owner, shop.org)
    contacts = c.post("/api/v1/whatsapp/campaigns/import-contacts/", {"file": _csv()}, format="multipart").json()["contacts"]

    body = {"name": "Imported", "audience": "upload", "message": "Hello {name}, offer at {shop} today", "contacts": contacts}
    r = c.post("/api/v1/whatsapp/campaigns/", body, format="json")
    assert r.status_code == 400 and "consent_confirmed" in str(r.json())

    r = c.post("/api/v1/whatsapp/campaigns/", {**body, "consent_confirmed": True}, format="json")
    assert r.status_code == 201, r.json()
    assert r.json()["total"] == 3 and r.json()["audience"] == "upload"
    names = sorted(CampaignRecipient.objects.values_list("name", flat=True))
    assert names == ["Asha", "Old customer", "Ravi"]
    assert CampaignRecipient.objects.get(name="Asha").message == "Hello Asha, offer at Patil Kirana today"
    new = Customer.objects.get(organization=shop.org, phone="+919876543210")
    assert new.consent_whatsapp and new.consent_updated_at
    known.refresh_from_db()
    assert known.consent_whatsapp is True
    assert Customer.objects.get(pk=stopped.pk).consent_whatsapp is False


def test_upload_audience_needs_contacts(shop, client_for):
    r = client_for(shop.owner, shop.org).post("/api/v1/whatsapp/campaigns/", {
        "name": "X", "audience": "upload", "message": "Hello there friend", "consent_confirmed": True}, format="json")
    assert r.status_code == 400 and "contacts" in str(r.json())
