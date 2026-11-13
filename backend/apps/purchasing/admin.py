from django.contrib import admin

from .models import GoodsReceipt, PurchaseOrder, Supplier, SupplierInvoice

for model in (Supplier, PurchaseOrder, GoodsReceipt, SupplierInvoice):
    admin.site.register(model)
