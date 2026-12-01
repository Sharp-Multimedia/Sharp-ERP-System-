"""Keep only the four designer styles.

1. Every festival gets the four designer templates (built-in festivals from the catalog, business festivals in their colours).
2. Posters made from a retired template move to the same festival's closest designer template; their text, colours the
   business picked and published images are kept. A retired style picked in the editor is dropped.
3. Templates a business designed itself keep their name, text and colours and switch to Noir Gold (dark) or Ivory Serif.
4. The retired templates are deleted once no poster uses them.
"""

from django.db import migrations, models

RETIRED = {
    "royal_heritage": "minimal_arch",
    "ribbon_celebration": "minimal_arch",
    "midnight_velvet": "minimal_noir",
    "neon_aurora": "minimal_noir",
    "deco_luxe": "minimal_noir",
    "mandala_symphony": "minimal_colorfield",
    "bazaar_grand_sale": "minimal_colorfield",
    "editorial_magazine": "minimal_ivory",
    "watercolor_craft": "minimal_ivory",
    "minimal_monolith": "minimal_ivory",
}


def forwards(apps, schema_editor):
    from apps.posters.catalog import FESTIVAL_DEFINITIONS, template_specs_for_custom_festival, template_specs_for_festival

    Festival = apps.get_model("posters", "Festival")
    PosterTemplate = apps.get_model("posters", "PosterTemplate")
    FestivalPoster = apps.get_model("posters", "FestivalPoster")
    builtin = {f["slug"]: f for f in FESTIVAL_DEFINITIONS}

    for fest in Festival.objects.all():
        have = set(PosterTemplate.objects.filter(festival=fest).values_list("slug", flat=True))
        is_builtin = fest.is_system and fest.organization_id is None and fest.slug in builtin
        specs = template_specs_for_festival(builtin[fest.slug]) if is_builtin else template_specs_for_custom_festival(fest)
        for spec in specs:
            if spec["slug"] in have:
                continue
            PosterTemplate.objects.create(
                festival=fest,
                organization_id=None if is_builtin else fest.organization_id,
                is_system=is_builtin,
                is_published=is_builtin or fest.organization_id is None,
                **{**spec, "style_variant": str(spec["style_variant"]), "aspect_ratio": str(spec["aspect_ratio"])},
            )

    # Templates a business designed: keep them, on a designer style.
    for tpl in PosterTemplate.objects.filter(tier="custom", style_variant__in=RETIRED):
        tokens = dict(tpl.design_tokens or {})
        tpl.style_variant = "minimal_noir" if tokens.get("dark") else "minimal_ivory"
        tokens["styleVariant"] = tpl.style_variant
        tokens["showMandala"] = tokens["showSparkles"] = False
        tpl.design_tokens = tokens
        tpl.save(update_fields=["style_variant", "design_tokens"])

    for poster in FestivalPoster.objects.select_related("template"):
        changed = []
        custom = dict(poster.custom_tokens or {})
        if custom.get("styleVariant") in RETIRED:
            custom.pop("styleVariant")
            poster.custom_tokens = custom
            changed.append("custom_tokens")
        old = poster.template.style_variant
        if old in RETIRED:
            target = (
                PosterTemplate.objects.filter(festival_id=poster.festival_id, style_variant=RETIRED[old])
                .exclude(tier="custom")
                .filter(models.Q(organization_id=poster.organization_id) | models.Q(organization__isnull=True))
                .order_by("-is_system")
                .first()
            )
            if target:
                poster.template = target
                changed.append("template")
        if changed:
            poster.save(update_fields=changed)

    PosterTemplate.objects.filter(style_variant__in=RETIRED).exclude(tier="custom").exclude(posters__isnull=False).delete()


class Migration(migrations.Migration):
    dependencies = [("posters", "0002_minimal_styles")]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
