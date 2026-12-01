from django.contrib import admin

from .models import Festival, FestivalPoster, PosterBrandSettings, PosterTemplate


@admin.register(Festival)
class FestivalAdmin(admin.ModelAdmin):
    list_display = ("name", "festival_date", "category", "organization", "is_system", "is_active")
    list_filter = ("category", "is_system", "is_active")
    search_fields = ("name", "slug")


@admin.register(PosterTemplate)
class PosterTemplateAdmin(admin.ModelAdmin):
    list_display = ("name", "festival", "style_variant", "tier", "organization", "is_system", "is_published", "sort_order")
    list_filter = ("style_variant", "tier", "is_system", "is_published")
    search_fields = ("name", "slug")


@admin.register(PosterBrandSettings)
class PosterBrandSettingsAdmin(admin.ModelAdmin):
    list_display = ("brand_name", "scope", "organization", "auto_create_enabled", "auto_days_before")
    list_filter = ("scope", "auto_create_enabled")


@admin.register(FestivalPoster)
class FestivalPosterAdmin(admin.ModelAdmin):
    list_display = ("title", "festival", "template", "scope", "organization", "status", "is_auto_created")
    list_filter = ("scope", "status", "is_auto_created", "aspect_ratio")
    search_fields = ("title", "brand_name", "headline")
