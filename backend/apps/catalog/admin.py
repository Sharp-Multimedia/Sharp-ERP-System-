from django.contrib import admin

from .models import (
    Brand,
    Category,
    Product,
    ProductBarcode,
    ProductTranslation,
    ProductUnitConversion,
    TaxRate,
    Unit,
)


class TranslationInline(admin.TabularInline):
    model = ProductTranslation
    extra = 0


class BarcodeInline(admin.TabularInline):
    model = ProductBarcode
    extra = 0
    fields = ["barcode", "unit"]


class ConversionInline(admin.TabularInline):
    model = ProductUnitConversion
    extra = 0


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = ["sku", "name", "organization", "selling_price", "status"]
    search_fields = ["sku", "name", "barcodes__barcode"]
    list_filter = ["status"]
    inlines = [TranslationInline, BarcodeInline, ConversionInline]


for model in (Unit, TaxRate, Category, Brand):
    admin.site.register(model)
