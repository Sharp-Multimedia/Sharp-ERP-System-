"""Single source of truth for permission codes and default role grants.

Codes are stable strings stored on Role.permissions. Add new codes here as modules land;
the owner role implicitly receives every code, including ones added later.
"""

PERMISSION_GROUPS: dict[str, list[str]] = {
    "organization": ["org.manage", "settings.manage", "subscription.manage"],
    "stores": ["store.view", "store.manage", "counter.manage", "device.manage"],
    "staff": ["member.view", "member.manage", "role.manage"],
    "audit": ["audit.view"],
    "catalog": ["catalog.view", "catalog.manage", "catalog.import", "label.print"],
    "inventory": ["inventory.view", "inventory.adjust", "inventory.approve", "inventory.transfer"],
    "purchasing": ["purchase.view", "purchase.manage", "purchase.approve", "supplier.manage"],
    "pos": [
        "pos.sell",
        "pos.discount",
        "pos.credit_sale",
        "pos.cancel",
        "pos.refund",
        "pos.refund_approve",
        "shift.manage",
        "shift.view_all",
    ],
    "customers": ["customer.view", "customer.view_pii", "customer.manage"],
    "marketing": ["whatsapp.manage"],
    "finance": ["payment.view", "payment.manage", "expense.view", "expense.manage"],
    "reports": ["report.view", "report.financial", "report.export"],
    "hr": ["hr.view", "hr.manage", "payroll.manage"],
}

ALL_PERMISSIONS: frozenset[str] = frozenset(code for codes in PERMISSION_GROUPS.values() for code in codes)

OWNER = "owner"

# Default grants copied into each organization's system roles at registration.
DEFAULT_ROLES: dict[str, dict] = {
    OWNER: {"name": "Organization owner", "permissions": sorted(ALL_PERMISSIONS)},
    "store_manager": {
        "name": "Store manager",
        "permissions": [
            "store.view",
            "counter.manage",
            "device.manage",
            "member.view",
            "catalog.view",
            "catalog.manage",
            "catalog.import",
            "label.print",
            "whatsapp.manage",
            "inventory.view",
            "inventory.adjust",
            "inventory.approve",
            "inventory.transfer",
            "purchase.view",
            "purchase.manage",
            "purchase.approve",
            "supplier.manage",
            "pos.sell",
            "pos.discount",
            "pos.credit_sale",
            "pos.cancel",
            "pos.refund",
            "pos.refund_approve",
            "shift.manage",
            "shift.view_all",
            "customer.view",
            "customer.view_pii",
            "customer.manage",
            "payment.view",
            "expense.view",
            "expense.manage",
            "report.view",
            "report.export",
            "hr.view",
            "hr.manage",
        ],
    },
    "cashier": {
        "name": "Cashier",
        "permissions": [
            "store.view",
            "catalog.view",
            "pos.sell",
            "pos.refund",
            "shift.manage",
            "customer.view",
            "customer.manage",
        ],
    },
    "inventory_manager": {
        "name": "Inventory manager",
        "permissions": [
            "store.view",
            "catalog.view",
            "catalog.manage",
            "catalog.import",
            "label.print",
            "inventory.view",
            "inventory.adjust",
            "inventory.transfer",
            "purchase.view",
            "report.view",
        ],
    },
    "purchase_manager": {
        "name": "Purchase manager",
        "permissions": [
            "store.view",
            "catalog.view",
            "inventory.view",
            "purchase.view",
            "purchase.manage",
            "purchase.approve",
            "supplier.manage",
            "report.view",
        ],
    },
    "accountant": {
        "name": "Accountant",
        "permissions": [
            "store.view",
            "purchase.view",
            "payment.view",
            "payment.manage",
            "expense.view",
            "expense.manage",
            "customer.view",
            "shift.view_all",
            "report.view",
            "report.financial",
            "report.export",
            "hr.view",
            "payroll.manage",
        ],
    },
    "auditor": {
        "name": "Auditor",
        "permissions": [
            "store.view",
            "member.view",
            "audit.view",
            "catalog.view",
            "inventory.view",
            "purchase.view",
            "payment.view",
            "expense.view",
            "shift.view_all",
            "report.view",
            "report.financial",
        ],
    },
}

assert all(set(r["permissions"]) <= ALL_PERMISSIONS for r in DEFAULT_ROLES.values())
