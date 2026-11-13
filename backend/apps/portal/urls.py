from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("online-orders", views.OnlineOrderViewSet, basename="online-order")

P = "portal/<slug:slug>/"
urlpatterns = [
    path(P + "shop/", views.ShopView.as_view(), name="portal-shop"),
    path(P + "login/", views.LoginView.as_view(), name="portal-login"),
    path(P + "logout/", views.LogoutView.as_view(), name="portal-logout"),
    path(P + "me/", views.MeView.as_view(), name="portal-me"),
    path(P + "password/", views.PasswordView.as_view(), name="portal-password"),
    path(P + "bills/", views.BillsView.as_view(), name="portal-bills"),
    path(P + "bills/<uuid:bill_id>/", views.BillDetailView.as_view(), name="portal-bill"),
    path(P + "ledger/", views.LedgerView.as_view(), name="portal-ledger"),
    path(P + "categories/", views.CategoriesView.as_view(), name="portal-categories"),
    path(P + "products/", views.ProductsView.as_view(), name="portal-products"),
    path(P + "orders/", views.OrdersView.as_view(), name="portal-orders"),
    path(P + "orders/<uuid:order_id>/", views.OrderDetailView.as_view(), name="portal-order"),
    path(P + "orders/<uuid:order_id>/cancel/", views.OrderCancelView.as_view(), name="portal-order-cancel"),
    *router.urls,
]
