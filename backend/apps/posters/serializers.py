from rest_framework import serializers

from .models import AspectRatio, Festival, FestivalPoster, PosterBrandSettings, PosterTemplate, StyleVariant
from .services import days_until


class FestivalSerializer(serializers.ModelSerializer):
    days_until = serializers.SerializerMethodField()
    template_count = serializers.IntegerField(read_only=True, default=0)
    is_custom = serializers.SerializerMethodField()

    class Meta:
        model = Festival
        fields = [
            "id",
            "slug",
            "name",
            "name_hi",
            "name_mr",
            "category",
            "festival_date",
            "lead_days",
            "days_until",
            "motif_key",
            "default_greeting",
            "default_greeting_hi",
            "default_greeting_mr",
            "default_offer_headline",
            "default_offer_badge",
            "accent_colors",
            "is_system",
            "is_active",
            "is_custom",
            "template_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "slug", "is_system", "is_custom", "template_count", "created_at", "updated_at"]

    def get_days_until(self, obj) -> int:
        return days_until(obj.festival_date)

    def get_is_custom(self, obj) -> bool:
        return not obj.is_system


class PosterTemplateSerializer(serializers.ModelSerializer):
    festival_name = serializers.CharField(source="festival.name", read_only=True, default="")
    festival_slug = serializers.CharField(source="festival.slug", read_only=True, default="")
    is_custom = serializers.SerializerMethodField()

    class Meta:
        model = PosterTemplate
        fields = [
            "id",
            "festival",
            "festival_name",
            "festival_slug",
            "slug",
            "name",
            "subtitle",
            "style_variant",
            "tier",
            "aspect_ratio",
            "design_tokens",
            "default_headline",
            "default_subheadline",
            "default_offer_text",
            "default_offer_badge",
            "default_cta_text",
            "is_system",
            "is_published",
            "is_custom",
            "sort_order",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "slug", "is_system", "is_custom", "created_at", "updated_at"]

    def get_is_custom(self, obj) -> bool:
        return not obj.is_system

    def validate_style_variant(self, v):
        if v not in StyleVariant.values:
            raise serializers.ValidationError("Unsupported template style variant.")
        return v

    def validate_aspect_ratio(self, v):
        if v not in AspectRatio.values:
            raise serializers.ValidationError("Unsupported aspect ratio.")
        return v


class PosterBrandSettingsSerializer(serializers.ModelSerializer):
    has_logo = serializers.SerializerMethodField()

    class Meta:
        model = PosterBrandSettings
        fields = [
            "id",
            "scope",
            "organization",
            "brand_name",
            "tagline",
            "phone",
            "email",
            "address",
            "website",
            "primary_color",
            "accent_color",
            "has_logo",
            "auto_create_enabled",
            "auto_days_before",
            "default_aspect_ratio",
            "updated_at",
        ]
        read_only_fields = ["id", "scope", "organization", "has_logo", "updated_at"]

    def get_has_logo(self, obj) -> bool:
        return bool(obj.logo)


class FestivalPosterSerializer(serializers.ModelSerializer):
    festival_name = serializers.CharField(source="festival.name", read_only=True)
    festival_name_hi = serializers.CharField(source="festival.name_hi", read_only=True)
    festival_name_mr = serializers.CharField(source="festival.name_mr", read_only=True)
    festival_slug = serializers.CharField(source="festival.slug", read_only=True)
    festival_date = serializers.DateField(source="festival.festival_date", read_only=True)
    festival_motif = serializers.CharField(source="festival.motif_key", read_only=True)
    days_until = serializers.SerializerMethodField()
    template_name = serializers.CharField(source="template.name", read_only=True)
    style_variant = serializers.CharField(source="template.style_variant", read_only=True)
    design_tokens = serializers.JSONField(source="template.design_tokens", read_only=True)
    has_logo = serializers.SerializerMethodField()
    has_rendered_image = serializers.SerializerMethodField()

    class Meta:
        model = FestivalPoster
        fields = [
            "id",
            "scope",
            "organization",
            "festival",
            "festival_name",
            "festival_name_hi",
            "festival_name_mr",
            "festival_slug",
            "festival_date",
            "festival_motif",
            "days_until",
            "template",
            "template_name",
            "style_variant",
            "design_tokens",
            "title",
            "brand_name",
            "tagline",
            "headline",
            "subheadline",
            "offer_badge",
            "offer_text",
            "cta_text",
            "phone",
            "address",
            "website",
            "aspect_ratio",
            "custom_tokens",
            "design",
            "has_logo",
            "has_rendered_image",
            "is_auto_created",
            "is_customized",
            "status",
            "last_whatsapp_template",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "scope",
            "organization",
            "is_auto_created",
            "has_logo",
            "has_rendered_image",
            "last_whatsapp_template",
            "created_at",
            "updated_at",
        ]

    def get_days_until(self, obj) -> int:
        return days_until(obj.festival.festival_date)

    def get_has_logo(self, obj) -> bool:
        return bool(obj.logo_image)

    def get_has_rendered_image(self, obj) -> bool:
        return bool(obj.rendered_image)


class AutoGenerateSerializer(serializers.Serializer):
    festival = serializers.UUIDField(required=False, allow_null=True)
    all_templates = serializers.BooleanField(required=False, default=False)
    force = serializers.BooleanField(required=False, default=True)
    organization_id = serializers.UUIDField(required=False, allow_null=True)
