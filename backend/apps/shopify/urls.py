from django.urls import path

from . import views

urlpatterns = [
    path("shopify/", views.ShopifyView.as_view(), name="shopify"),
    path("shopify/webhook/", views.ShopifyWebhookView.as_view(), name="shopify-webhook"),
    path("shopify/gokwik/webhook/", views.GoKwikWebhookView.as_view(), name="gokwik-webhook"),
]
