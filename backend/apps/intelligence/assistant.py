"""AI Business Manager: answers owners' questions from their own ERP data, in English, Hindi or Marathi.

Flow: language → period (server-side) → intent (rules, optionally free AI on the question text only) → metric
functions (permission-checked, tenant-bound) → answer from templates. Every number in an answer comes from
metrics.py; nothing is invented or estimated by a language model.
"""

import re
from decimal import Decimal

from django.db.models import Q
from django.utils import timezone

from apps.catalog.models import Product

from . import metrics as M
from .periods import Period, parse_period, period_label
from .providers import classify_with_ai, external_ai_enabled
from .router import Parsed, parse

DEVANAGARI = re.compile(r"[ऀ-ॿ]")
MARATHI_HINTS = ("आहे", "किती", "झाली", "विक्री", "नफा", "दाखवा", "माझ्या", "आजची", "काल", "थकबाकी", "कोणत", "मागील", "ग्राहकांची",
                 "महिन्यात", "आठवड्यात", "शिल्लक", "पुरवठादार", "जास्त", "सर्वात", "करा", "द्या", "उद्या")


def detect_language(text: str, preferred: str | None = None) -> str:
    if DEVANAGARI.search(text or ""):
        return "mr" if any(h in text for h in MARATHI_HINTS) else "hi"
    return preferred if preferred in ("en", "hi", "mr") else "en"


def T(lang: str, en: str, hi: str, mr: str) -> str:  # noqa: N802
    return {"hi": hi, "mr": mr}.get(lang, en)


def inr(v) -> str:
    """₹1,23,456.78 (Indian grouping)."""
    if v is None:
        return "—"
    d = Decimal(v).quantize(Decimal("0.01"))
    neg = d < 0
    whole, frac = f"{abs(d):.2f}".split(".")
    if len(whole) > 3:
        rest, groups = whole[:-3], [whole[-3:]]
        while len(rest) > 2:
            groups.insert(0, rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.insert(0, rest)
        whole = ",".join(groups)
    return f"{'-' if neg else ''}₹{whole}.{frac}"


def qty(v) -> str:
    d = Decimal(v or 0).normalize()
    return f"{d:f}"


SUGGESTIONS = {
    "en": ["How much did I sell yesterday?", "What is my gross profit this month?", "Top 10 products this month",
           "Which products are selling slowly?", "Which customers have pending payments?", "How much money is blocked in stock?",
           "What should I purchase tomorrow?", "Show my monthly performance", "Which branch is performing best?"],
    "hi": ["कल की बिक्री कितनी हुई?", "इस महीने का मुनाफा कितना है?", "इस महीने के टॉप 10 प्रॉडक्ट", "कौन से प्रॉडक्ट धीमे बिक रहे हैं?",
           "किन ग्राहकों का उधार बाकी है?", "स्टॉक में कितना पैसा फंसा है?", "कल क्या खरीदना चाहिए?", "महीनेवार प्रदर्शन दिखाओ"],
    "mr": ["आजची विक्री किती झाली?", "कालचा नफा दाखवा", "या महिन्यात सर्वाधिक विकलेले 10 प्रॉडक्ट", "कोणत्या ग्राहकांची थकबाकी आहे?",
           "कोणता माल हलत नाही?", "स्टॉकमध्ये किती पैसे अडकले आहेत?", "उद्या काय खरेदी करावे?", "महिनावार कामगिरी दाखवा"],
}


def _reply(lang, intent, answer, *, metrics=None, items=None, actions=None, chart=None, sources=None, period=None, followups=None):
    return {
        "intent": intent, "language": lang, "answer": answer,
        "spoken": answer.replace("₹", T(lang, "rupees ", "रुपये ", "रुपये ")),
        "metrics": metrics or [], "items": items or [], "actions": actions or [], "chart": chart,
        "sources": [s for s in (sources or []) if s],
        "period": {"label": period_label(period, lang), "start": period.start, "end": period.end} if period else None,
        "suggestions": followups or SUGGESTIONS[lang][:4],
    }


def _denied(lang: str, intent: str) -> dict:
    return _reply(lang, intent, T(
        lang,
        "You don't have permission to see this information. Ask the owner if you need it.",
        "आपको यह जानकारी देखने की अनुमति नहीं है। ज़रूरत हो तो मालिक से पूछें।",
        "ही माहिती पाहण्याची तुम्हाला परवानगी नाही. गरज असल्यास मालकांना विचारा.",
    ))


def _find_products(ctx, terms: list[str]):
    if not terms:
        return []
    qs = Product.objects.filter(organization=ctx.organization)
    cond = Q()
    for t in terms:
        cond |= Q(name__icontains=t) | Q(translations__name__icontains=t) | Q(sku__iexact=t)
    found = list(qs.filter(cond).distinct()[:8])
    # Prefer products matching every term ("basmati rice" over every "rice").
    best = [p for p in found if all(t in (p.name.lower() + " " + p.sku.lower()) for t in terms if t.isascii())]
    return best or found


def _change_text(lang, change):
    if change is None:
        return ""
    if change >= 0:
        return T(lang, f" That is {change}% more than the previous period.", f" यह पिछली अवधि से {change}% ज़्यादा है।", f" हे मागील कालावधीपेक्षा {change}% जास्त आहे.")
    return T(lang, f" That is {abs(change)}% less than the previous period.", f" यह पिछली अवधि से {abs(change)}% कम है।", f" हे मागील कालावधीपेक्षा {abs(change)}% कमी आहे.")


# ---------------------------------------------------------------- one handler per intent
def _sales(ctx, lang, p: Period, store):
    s = M.sales_summary(ctx, p, store)
    pl = period_label(p, lang)
    if not s["bills"]:
        ans = T(lang, f"{pl}: no completed bills yet.", f"{pl}: अभी तक कोई बिल नहीं बना।", f"{pl}: अजून एकही बिल झाले नाही.")
    else:
        ans = T(
            lang,
            f"{pl} your sales were {inr(s['net_sales'])} from {s['bills']} bills (average bill {inr(s['avg_bill'])}).",
            f"{pl} आपकी बिक्री {inr(s['net_sales'])} रही, {s['bills']} बिलों से (औसत बिल {inr(s['avg_bill'])})।",
            f"{pl} तुमची विक्री {inr(s['net_sales'])} झाली, {s['bills']} बिलांमधून (सरासरी बिल {inr(s['avg_bill'])}).",
        ) + _change_text(lang, s["change_pct"])
        if s["returns"]:
            ans += T(lang, f" Returns of {inr(s['returns'])} are already subtracted.", f" {inr(s['returns'])} की वापसी घटा दी गई है।", f" {inr(s['returns'])} परतावा वजा केला आहे.")
    metrics = [
        {"label": T(lang, "Net sales", "शुद्ध बिक्री", "निव्वळ विक्री"), "value": inr(s["net_sales"])},
        {"label": T(lang, "Bills", "बिल", "बिले"), "value": str(s["bills"])},
        {"label": T(lang, "Average bill", "औसत बिल", "सरासरी बिल"), "value": inr(s["avg_bill"])},
        {"label": T(lang, "Discounts given", "दी गई छूट", "दिलेली सूट"), "value": inr(s["discounts"])},
    ]
    chart = {"type": "bar", "title": T(lang, "Sales per day", "रोज़ की बिक्री", "दररोजची विक्री"), "unit": "₹",
             "points": [{"label": f"{x['date']:%d %b}", "value": float(x["value"])} for x in s["series"]]} if len(s["series"]) > 1 else None
    if ctx.has("report.financial") and s["bills"]:
        try:
            gp = M.gross_profit(ctx, p, store)
            metrics.append({"label": T(lang, "Gross profit", "सकल मुनाफा", "एकूण नफा"), "value": f"{inr(gp['gross_profit'])} ({gp['margin_pct']}%)"})
        except M.NotAllowed:
            pass
    return _reply(lang, "sales", ans, metrics=metrics, chart=chart, sources=[s["source"]], period=p,
                  actions=[{"label": T(lang, "Open sales", "बिक्री खोलें", "विक्री उघडा"), "to": "/sales"}])


def _gross_profit(ctx, lang, p, store, net=False):
    gp = M.gross_profit(ctx, p, store)
    pl = period_label(p, lang)
    ans = T(
        lang,
        f"{pl} gross profit was {inr(gp['gross_profit'])} on sales of {inr(gp['revenue_ex_gst'])} before GST — a margin of {gp['margin_pct'] or 0}%.",
        f"{pl} सकल मुनाफा {inr(gp['gross_profit'])} रहा, GST से पहले {inr(gp['revenue_ex_gst'])} की बिक्री पर — मार्जिन {gp['margin_pct'] or 0}%।",
        f"{pl} एकूण नफा {inr(gp['gross_profit'])} झाला, GST पूर्वी {inr(gp['revenue_ex_gst'])} विक्रीवर — मार्जिन {gp['margin_pct'] or 0}%.",
    )
    if net:
        ans = T(
            lang,
            "Net profit needs your expenses (rent, salaries, electricity…), and expenses are not recorded in Sharp ERP yet, so I can't give a correct net profit. ",
            "शुद्ध मुनाफे के लिए खर्च (किराया, वेतन, बिजली…) चाहिए, जो अभी Sharp ERP में दर्ज नहीं होते, इसलिए सही शुद्ध मुनाफा नहीं बता सकता। ",
            "निव्वळ नफ्यासाठी खर्च (भाडे, पगार, वीज…) लागतो, जो अजून Sharp ERP मध्ये नोंदवला जात नाही, म्हणून अचूक निव्वळ नफा सांगता येत नाही. ",
        ) + ans
    if gp["lines_without_cost"]:
        ans += T(lang, f" Note: {gp['lines_without_cost']} sold lines had no purchase cost, so profit may be overstated.",
                 f" ध्यान दें: {gp['lines_without_cost']} बिकी लाइनों की खरीद कीमत दर्ज नहीं थी, इसलिए मुनाफा ज़्यादा दिख सकता है।",
                 f" लक्षात घ्या: {gp['lines_without_cost']} विक्री ओळींची खरेदी किंमत नव्हती, त्यामुळे नफा जास्त दिसू शकतो.")
    metrics = [
        {"label": T(lang, "Sales before GST", "GST से पहले बिक्री", "GST पूर्वी विक्री"), "value": inr(gp["revenue_ex_gst"])},
        {"label": T(lang, "Cost of goods", "माल की लागत", "मालाची किंमत"), "value": inr(gp["cost_of_goods"])},
        {"label": T(lang, "Gross profit", "सकल मुनाफा", "एकूण नफा"), "value": inr(gp["gross_profit"])},
        {"label": T(lang, "Margin", "मार्जिन", "मार्जिन"), "value": f"{gp['margin_pct'] or 0}%"},
    ]
    return _reply(lang, "net_profit" if net else "gross_profit", ans, metrics=metrics, sources=[gp["source"]], period=p,
                  actions=[{"label": T(lang, "Open reports", "रिपोर्ट खोलें", "रिपोर्ट उघडा"), "to": "/analytics"}])


def _top(ctx, lang, p, store, parsed: Parsed, least=False):
    r = M.top_products(ctx, p, by=parsed.by, limit=parsed.limit, store_id=store, ascending=least)
    pl = period_label(p, lang)
    if not r["items"]:
        return _reply(lang, "top_products", T(lang, f"{pl}: nothing sold yet.", f"{pl}: अभी कुछ नहीं बिका।", f"{pl}: अजून काही विकले नाही."), period=p, sources=[r["source"]])
    by = {"profit": T(lang, "profit", "मुनाफे", "नफ्या"), "qty": T(lang, "quantity", "मात्रा", "नगां"), "revenue": T(lang, "sales", "बिक्री", "विक्री")}[r["by"]]
    first = r["items"][0]
    ans = T(lang, f"{pl}, by {by}: {first['name']} is {'last' if least else 'first'}.", f"{pl}, {by} के हिसाब से: {first['name']} {'सबसे नीचे' if least else 'सबसे ऊपर'} है।",
            f"{pl}, {by}नुसार: {first['name']} {'सर्वात खाली' if least else 'पहिल्या क्रमांकावर'} आहे.")
    items = [{"title": i["name"], "detail": T(lang, f"Qty {qty(i['qty'])}", f"मात्रा {qty(i['qty'])}", f"नग {qty(i['qty'])}"),
              "value": inr(i["profit"]) if r["by"] == "profit" else (qty(i["qty"]) if r["by"] == "qty" else inr(i["revenue"]))} for i in r["items"]]
    chart = {"type": "bar", "title": T(lang, f"Top products by {by}", f"{by} के हिसाब से टॉप प्रॉडक्ट", f"{by}नुसार टॉप प्रॉडक्ट"),
             "unit": "" if r["by"] == "qty" else "₹",
             "points": [{"label": i["name"][:18], "value": float(i["qty"] if r["by"] == "qty" else (i["profit"] if r["by"] == "profit" else i["revenue"]))} for i in r["items"][:10]]}
    return _reply(lang, "top_products", ans, items=items, chart=chart, sources=[r["source"]], period=p,
                  actions=[{"label": T(lang, "Open products", "प्रॉडक्ट खोलें", "प्रॉडक्ट उघडा"), "to": "/products"}])


def _slow(ctx, lang, store, parsed):
    r = M.slow_movers(ctx, days=parsed.days or 30, store_id=store)
    if not r["items"]:
        return _reply(lang, "slow_movers", T(lang, "Good news — everything in stock sold reasonably in the last 30 days.",
                                             "अच्छी खबर — पिछले 30 दिनों में स्टॉक का सामान ठीक बिका।", "चांगली बातमी — मागील 30 दिवसांत सर्व माल व्यवस्थित विकला."),
                      sources=[r["source"]])
    ans = T(lang, f"{r['count']} items are selling slowly (less than 10% of their stock sold in {r['days']} days).",
            f"{r['count']} आइटम धीमे बिक रहे हैं ({r['days']} दिनों में स्टॉक का 10% से कम बिका)।",
            f"{r['count']} वस्तू हळू विकल्या जात आहेत ({r['days']} दिवसांत स्टॉकच्या 10% पेक्षा कमी विक्री).")
    items = [{"title": i["name"], "detail": T(lang, f"Sold {qty(i['sold'])}", f"बिका {qty(i['sold'])}", f"विकले {qty(i['sold'])}"),
              "value": T(lang, f"{qty(i['on_hand'])} in stock", f"{qty(i['on_hand'])} स्टॉक में", f"{qty(i['on_hand'])} स्टॉकमध्ये")} for i in r["items"]]
    return _reply(lang, "slow_movers", ans, items=items, sources=[r["source"]],
                  actions=[{"label": T(lang, "Open stock", "स्टॉक खोलें", "स्टॉक उघडा"), "to": "/inventory"}])


def _stock_value(ctx, lang, store):
    r = M.stock_valuation(ctx, store)
    ans = T(lang, f"Your stock is worth {inr(r['stock_value'])} at cost. {inr(r['blocked_value'])} of it ({r['blocked_pct'] or 0}%) is in items that haven't sold in {r['idle_days']} days.",
            f"आपका स्टॉक लागत पर {inr(r['stock_value'])} का है। इसमें से {inr(r['blocked_value'])} ({r['blocked_pct'] or 0}%) उन आइटम में फंसा है जो {r['idle_days']} दिनों से नहीं बिके।",
            f"तुमचा स्टॉक खरेदी किमतीने {inr(r['stock_value'])} चा आहे. त्यापैकी {inr(r['blocked_value'])} ({r['blocked_pct'] or 0}%) {r['idle_days']} दिवसांत न विकलेल्या मालात अडकले आहेत.")
    metrics = [{"label": T(lang, "Stock value", "स्टॉक मूल्य", "स्टॉक मूल्य"), "value": inr(r["stock_value"])},
               {"label": T(lang, "Blocked (no sale)", "फंसा (बिक्री नहीं)", "अडकलेले"), "value": inr(r["blocked_value"])},
               {"label": T(lang, "Products in stock", "स्टॉक में प्रॉडक्ट", "स्टॉकमधील प्रॉडक्ट"), "value": str(r["products_in_stock"])}]
    items = [{"title": i["name"], "detail": qty(i["qty"]), "value": inr(i["value"])} for i in r["idle_items"]]
    return _reply(lang, "stock_value", ans, metrics=metrics, items=items, sources=[r["source"]],
                  actions=[{"label": T(lang, "Open stock", "स्टॉक खोलें", "स्टॉक उघडा"), "to": "/inventory"}])


def _reorder(ctx, lang, store):
    r = M.reorder_list(ctx, store)
    if not r["items"]:
        return _reply(lang, "reorder", T(lang, "No product is below its minimum stock. Nothing urgent to buy.",
                                         "कोई प्रॉडक्ट न्यूनतम स्टॉक से कम नहीं है। अभी कुछ ज़रूरी खरीदना नहीं है।",
                                         "कोणताही प्रॉडक्ट किमान स्टॉकपेक्षा कमी नाही. तातडीने काही खरेदी करायचे नाही."), sources=[r["source"]])
    ans = T(lang, f"{r['count']} products are below minimum stock. Suggested purchase costs about {inr(r['est_total'])} at last purchase prices.",
            f"{r['count']} प्रॉडक्ट न्यूनतम स्टॉक से कम हैं। सुझाई गई खरीद पिछली कीमतों पर लगभग {inr(r['est_total'])} की है।",
            f"{r['count']} प्रॉडक्ट किमान स्टॉकपेक्षा कमी आहेत. सुचवलेली खरेदी मागील किमतींनुसार सुमारे {inr(r['est_total'])} ची आहे.")
    items = [{"title": i["name"], "detail": T(lang, f"Have {qty(i['on_hand'])}, min {qty(i['min_stock'])}", f"है {qty(i['on_hand'])}, न्यूनतम {qty(i['min_stock'])}", f"आहे {qty(i['on_hand'])}, किमान {qty(i['min_stock'])}") + (f" · {i['supplier']}" if i["supplier"] else ""),
              "value": T(lang, f"Buy {qty(i['suggested'])}", f"खरीदें {qty(i['suggested'])}", f"घ्या {qty(i['suggested'])}")} for i in r["items"]]
    return _reply(lang, "reorder", ans, items=items, sources=[r["source"]],
                  actions=[{"label": T(lang, "Create purchase order", "खरीद ऑर्डर बनाएं", "खरेदी ऑर्डर तयार करा"), "to": "/purchase-orders/new"}])


def _product_stock(ctx, lang, store, parsed):
    products = _find_products(ctx, parsed.product_terms)
    if not products:
        return _reply(lang, "product_stock", T(lang, "I couldn't find that product. Try its name as it appears in Products.",
                                               "वह प्रॉडक्ट नहीं मिला। प्रॉडक्ट सूची वाला नाम लिखें।", "तो प्रॉडक्ट सापडला नाही. प्रॉडक्ट यादीतील नाव लिहा."))
    r = M.product_stock(ctx, [p.pk for p in products], store)
    if not r["items"]:
        names = ", ".join(p.name for p in products[:3])
        return _reply(lang, "product_stock", T(lang, f"{names}: no stock right now.", f"{names}: अभी स्टॉक नहीं है।", f"{names}: सध्या स्टॉक नाही."), sources=[r["source"]])
    total: dict = {}
    for i in r["items"]:
        total.setdefault((i["name"], i["unit"]), Decimal(0))
        total[(i["name"], i["unit"])] += i["qty"]
    parts = [f"{n}: {qty(q)} {u}" for (n, u), q in total.items()]
    ans = T(lang, "In stock now — ", "अभी स्टॉक में — ", "सध्या स्टॉकमध्ये — ") + "; ".join(parts) + "."
    items = [{"title": i["name"], "detail": i["store"], "value": f"{qty(i['qty'])} {i['unit']}"} for i in r["items"]]
    return _reply(lang, "product_stock", ans, items=items, sources=[r["source"]])


def _expiry(ctx, lang, store, parsed):
    r = M.expiry_exposure(ctx, days=parsed.days or 30, store_id=store)
    if not r["count"]:
        return _reply(lang, "expiry", T(lang, f"Nothing expires in the next {r['days']} days.", f"अगले {r['days']} दिनों में कुछ एक्सपायर नहीं हो रहा।", f"पुढील {r['days']} दिवसांत काहीही एक्सपायर होत नाही."), sources=[r["source"]])
    val = f" ({inr(r['value'])})" if r["value"] is not None else ""
    ans = T(lang, f"{r['count']} batches{val} expire within {r['days']} days. Sell or return them first.",
            f"{r['count']} बैच{val} {r['days']} दिनों में एक्सपायर होंगे। इन्हें पहले बेचें या लौटाएं।",
            f"{r['count']} बॅच{val} {r['days']} दिवसांत एक्सपायर होतील. ते आधी विका किंवा परत करा.")
    items = [{"title": i["name"], "detail": f"{i['store']} · {i['expiry']:%d %b %Y}" + (T(lang, " · EXPIRED", " · एक्सपायर्ड", " · मुदत संपली") if i["expired"] else ""),
              "value": inr(i["value"]) if i["value"] is not None else qty(i["qty"])} for i in r["items"]]
    return _reply(lang, "expiry", ans, items=items, sources=[r["source"]], actions=[{"label": T(lang, "Open stock", "स्टॉक खोलें", "स्टॉक उघडा"), "to": "/inventory"}])


def _receivables(ctx, lang):
    r = M.receivables(ctx)
    if not r["count"]:
        return _reply(lang, "receivables", T(lang, "No customer owes you money right now.", "अभी किसी ग्राहक का उधार बाकी नहीं है।", "सध्या कोणत्याही ग्राहकाची थकबाकी नाही."), sources=[r["source"]])
    ans = T(lang, f"{r['count']} customers owe you {inr(r['total'])} in total.", f"{r['count']} ग्राहकों पर कुल {inr(r['total'])} उधार बाकी है।", f"{r['count']} ग्राहकांची एकूण {inr(r['total'])} थकबाकी आहे.")
    if r["names_hidden"]:
        ans += T(lang, " Names are hidden for your role.", " आपकी भूमिका के लिए नाम छिपे हैं।", " तुमच्या भूमिकेसाठी नावे लपवली आहेत.")
    items = [{"title": i["name"], "detail": "", "value": inr(i["due"])} for i in r["items"]]
    return _reply(lang, "receivables", ans, items=items, sources=[r["source"]],
                  actions=[{"label": T(lang, "Open customers", "ग्राहक खोलें", "ग्राहक उघडा"), "to": "/customers"}])


def _payables(ctx, lang):
    r = M.payables(ctx)
    if not r["count"]:
        return _reply(lang, "payables", T(lang, "You don't owe any supplier right now.", "अभी किसी सप्लायर का बकाया नहीं है।", "सध्या कोणत्याही पुरवठादाराचे देणे नाही."), sources=[r["source"]])
    ans = T(lang, f"You owe {r['count']} suppliers {inr(r['total'])} in total.", f"आपको {r['count']} सप्लायरों को कुल {inr(r['total'])} देना है।", f"तुम्हाला {r['count']} पुरवठादारांना एकूण {inr(r['total'])} देणे आहे.")
    items = [{"title": i["name"], "detail": "", "value": inr(i["due"])} for i in r["items"]]
    return _reply(lang, "payables", ans, items=items, sources=[r["source"]], actions=[{"label": T(lang, "Open suppliers", "सप्लायर खोलें", "पुरवठादार उघडा"), "to": "/suppliers"}])


def _branches(ctx, lang, p):
    r = M.branch_comparison(ctx, p)
    rows = r["rows"]
    pl = period_label(p, lang)
    if not rows or not any(x["sales"] for x in rows):
        return _reply(lang, "branches", T(lang, f"{pl}: no sales in any store yet.", f"{pl}: किसी दुकान में बिक्री नहीं।", f"{pl}: कोणत्याही दुकानात विक्री नाही."), period=p, sources=[r["source"]])
    best = rows[0]
    ans = T(lang, f"{pl}, {best['store']} leads with {inr(best['sales'])} in sales.", f"{pl}, {best['store']} सबसे आगे है — {inr(best['sales'])} बिक्री।", f"{pl}, {best['store']} आघाडीवर आहे — {inr(best['sales'])} विक्री.")
    items = [{"title": x["store"], "detail": T(lang, f"{x['bills']} bills", f"{x['bills']} बिल", f"{x['bills']} बिले") + (f" · {T(lang, 'margin', 'मार्जिन', 'मार्जिन')} {x['margin_pct']}%" if x.get("margin_pct") is not None else ""),
              "value": inr(x["sales"])} for x in rows]
    chart = {"type": "bar", "title": T(lang, "Sales by store", "दुकानवार बिक्री", "दुकाननिहाय विक्री"), "unit": "₹", "points": [{"label": x["store"][:18], "value": float(x["sales"])} for x in rows]}
    return _reply(lang, "branches", ans, items=items, chart=chart, period=p, sources=[r["source"]])


def _monthly(ctx, lang, store):
    r = M.monthly_performance(ctx, store_id=store)
    months = r["months"]
    total = sum((m["sales"] for m in months), Decimal(0))
    best = max(months, key=lambda m: m["sales"])
    ans = T(lang, f"Sales over the last {len(months)} months: {inr(total)}. Best month: {best['month']:%B %Y} ({inr(best['sales'])}).",
            f"पिछले {len(months)} महीनों की बिक्री: {inr(total)}। सबसे अच्छा महीना: {best['month']:%B %Y} ({inr(best['sales'])})।",
            f"मागील {len(months)} महिन्यांची विक्री: {inr(total)}. सर्वोत्तम महिना: {best['month']:%B %Y} ({inr(best['sales'])}).")
    items = [{"title": f"{m['month']:%b %Y}", "detail": (T(lang, "Gross profit ", "सकल मुनाफा ", "एकूण नफा ") + inr(m["gross_profit"])) if m["gross_profit"] is not None else "",
              "value": inr(m["sales"])} for m in months]
    chart = {"type": "line", "title": T(lang, "Monthly sales", "मासिक बिक्री", "मासिक विक्री"), "unit": "₹", "points": [{"label": f"{m['month']:%b}", "value": float(m["sales"])} for m in months]}
    return _reply(lang, "monthly", ans, items=items, chart=chart, sources=[r["source"]], actions=[{"label": T(lang, "Open reports", "रिपोर्ट खोलें", "रिपोर्ट उघडा"), "to": "/analytics"}])


def _overview(ctx, lang, store):
    snap = M.business_snapshot(ctx, store)
    parts, metrics = [], []
    if "sales" in snap:
        s = snap["sales"]
        parts.append(T(lang, f"today's sales are {inr(s['net_sales'])} from {s['bills']} bills", f"आज की बिक्री {inr(s['net_sales'])} ({s['bills']} बिल)", f"आजची विक्री {inr(s['net_sales'])} ({s['bills']} बिले)"))
        metrics.append({"label": T(lang, "Today's sales", "आज की बिक्री", "आजची विक्री"), "value": inr(s["net_sales"])})
    if "receivables" in snap:
        parts.append(T(lang, f"customers owe {inr(snap['receivables']['total'])}", f"ग्राहकों पर {inr(snap['receivables']['total'])} उधार", f"ग्राहकांची थकबाकी {inr(snap['receivables']['total'])}"))
        metrics.append({"label": T(lang, "Customer dues", "ग्राहक उधार", "ग्राहक थकबाकी"), "value": inr(snap["receivables"]["total"])})
    if "reorder" in snap:
        parts.append(T(lang, f"{snap['reorder']['count']} products need restocking", f"{snap['reorder']['count']} प्रॉडक्ट का स्टॉक कम है", f"{snap['reorder']['count']} प्रॉडक्टचा स्टॉक कमी आहे"))
        metrics.append({"label": T(lang, "To restock", "कम स्टॉक", "कमी स्टॉक"), "value": str(snap["reorder"]["count"])})
    if "expiry" in snap and snap["expiry"]["count"]:
        parts.append(T(lang, f"{snap['expiry']['count']} batches expire within 30 days", f"{snap['expiry']['count']} बैच 30 दिन में एक्सपायर होंगे", f"{snap['expiry']['count']} बॅच 30 दिवसांत एक्सपायर होतील"))
    if not parts:
        return _reply(lang, "overview", T(lang, "Ask me about sales, profit, stock, dues or top products.", "मुझसे बिक्री, मुनाफा, स्टॉक, उधार या टॉप प्रॉडक्ट के बारे में पूछें।", "मला विक्री, नफा, स्टॉक, थकबाकी किंवा टॉप प्रॉडक्टबद्दल विचारा."))
    ans = T(lang, "Quick snapshot: ", "एक नज़र में: ", "थोडक्यात: ") + "; ".join(parts) + "."
    return _reply(lang, "overview", ans, metrics=metrics, sources=[v["source"] for v in snap.values()])


def _customer(ctx, lang, c):
    r = M.customer_profile(ctx, c)
    if r["bills"]:
        ans = T(lang, f"{r['name']} has bought {r['bills']} times for {inr(r['total_spent'])} in total (average {inr(r['avg_bill'])}); last visit {r['last_visit']:%d %b %Y}.",
                f"{r['name']} ने {r['bills']} बार कुल {inr(r['total_spent'])} की खरीदारी की है (औसत {inr(r['avg_bill'])}); आख़िरी बार {r['last_visit']:%d %b %Y} को आए।",
                f"{r['name']} यांनी {r['bills']} वेळा एकूण {inr(r['total_spent'])} ची खरेदी केली आहे (सरासरी {inr(r['avg_bill'])}); शेवटची भेट {r['last_visit']:%d %b %Y}.")
    else:
        ans = T(lang, f"{r['name']} is your customer but has no completed bills yet.", f"{r['name']} आपके ग्राहक हैं, पर अभी तक कोई बिल नहीं बना।",
                f"{r['name']} तुमचे ग्राहक आहेत, पण अजून एकही बिल झाले नाही.")
    if r["due"] > 0:
        ans += T(lang, f" They owe you {inr(r['due'])}.", f" उन पर {inr(r['due'])} उधार बाकी है।", f" त्यांची {inr(r['due'])} थकबाकी आहे.")
    elif r["due"] < 0:
        ans += T(lang, f" You hold an advance of {inr(-r['due'])} for them.", f" उनका {inr(-r['due'])} एडवांस जमा है।", f" त्यांचा {inr(-r['due'])} आगाऊ जमा आहे.")
    else:
        ans += T(lang, " Nothing is due.", " कोई उधार बाकी नहीं।", " काहीही थकबाकी नाही.")
    metrics = [
        {"label": T(lang, "Due", "उधार", "थकबाकी"), "value": inr(r["due"])},
        {"label": T(lang, "Total purchases", "कुल खरीद", "एकूण खरेदी"), "value": inr(r["total_spent"])},
        {"label": T(lang, "Bills", "बिल", "बिले"), "value": str(r["bills"])},
        {"label": T(lang, "Credit limit", "उधार सीमा", "उधारी मर्यादा"), "value": inr(r["credit_limit"]) if r["credit_allowed"] else T(lang, "No credit", "उधार नहीं", "उधारी नाही")},
    ]
    if r["phone"]:
        metrics.append({"label": T(lang, "Mobile", "मोबाइल", "मोबाइल"), "value": r["phone"]})
    if r["loyalty_points"]:
        metrics.append({"label": T(lang, "Loyalty points", "लॉयल्टी पॉइंट", "लॉयल्टी पॉइंट"), "value": qty(r["loyalty_points"])})
    items = [{"title": i["name"], "detail": T(lang, f"Qty {qty(i['qty'])}", f"मात्रा {qty(i['qty'])}", f"नग {qty(i['qty'])}"), "value": inr(i["value"])} for i in r["top_items"]]
    return _reply(lang, "customer", ans, metrics=metrics, items=items, sources=[r["source"]],
                  actions=[{"label": T(lang, "Open customers", "ग्राहक खोलें", "ग्राहक उघडा"), "to": "/customers"}],
                  followups=[T(lang, "Which customers have pending payments?", "किन ग्राहकों का उधार बाकी है?", "कोणत्या ग्राहकांची थकबाकी आहे?")] + SUGGESTIONS[lang][:3])


def _not_understood(ctx, lang, terms, question=""):
    # Repeat the words as typed ("Rahul Deshmukh"), not lower-cased.
    wanted = set(terms[:3])
    names = " ".join(w for w in re.findall(r"[\wऀ-ॿ]+", question) if w.lower() in wanted)
    ans = T(lang, "I didn't understand that. I can answer questions about sales, profit, products, stock, what to buy, expiry, customer dues (or one customer by name), supplier dues, stores and monthly performance.",
            "मैं यह समझ नहीं पाया। मैं बिक्री, मुनाफा, प्रॉडक्ट, स्टॉक, क्या खरीदें, एक्सपायरी, ग्राहक उधार (या नाम से किसी ग्राहक), सप्लायर बकाया, दुकानें और महीनेवार प्रदर्शन के बारे में बता सकता हूँ।",
            "मला ते समजले नाही. मी विक्री, नफा, प्रॉडक्ट, स्टॉक, काय खरेदी करावे, एक्सपायरी, ग्राहक थकबाकी (किंवा नावाने एखादा ग्राहक), पुरवठादार देणे, दुकाने आणि महिनावार कामगिरीबद्दल सांगू शकतो.")
    if names and ctx.has("customer.view"):
        ans += T(lang, f" No customer or product named “{names}” was found.", f" “{names}” नाम का कोई ग्राहक या प्रॉडक्ट नहीं मिला।", f" “{names}” नावाचा ग्राहक किंवा प्रॉडक्ट सापडला नाही.")
    return _reply(lang, "unknown", ans, followups=SUGGESTIONS[lang][:6])


def _help(ctx, lang):
    return _reply(lang, "help", T(
        lang,
        f"Hello! I'm Sharp AI for {ctx.organization.name}. Ask about sales, profit, top or slow products, stock and its value, what to buy, expiry, customer dues, supplier dues, branches or monthly performance — by typing or with the mic.",
        f"नमस्ते! मैं {ctx.organization.name} का Sharp AI हूँ। बिक्री, मुनाफा, टॉप या धीमे प्रॉडक्ट, स्टॉक और उसकी कीमत, क्या खरीदें, एक्सपायरी, ग्राहक उधार, सप्लायर बकाया, दुकानें या महीनेवार प्रदर्शन पूछें — लिखकर या बोलकर।",
        f"नमस्कार! मी {ctx.organization.name} चा Sharp AI आहे. विक्री, नफा, टॉप किंवा हळू विकणारे प्रॉडक्ट, स्टॉक व त्याची किंमत, काय खरेदी करावे, एक्सपायरी, ग्राहक थकबाकी, पुरवठादार देणे, दुकाने किंवा महिनावार कामगिरी विचारा — लिहून किंवा बोलून.",
    ), followups=SUGGESTIONS[lang])


DEFAULT_PERIOD = {"monthly": "this_month", "top_products": "this_month", "least_products": "this_month", "branches": "this_month",
                  "gross_profit": "today", "net_profit": "this_month", "sales": "today"}


def answer(ctx, question: str, *, language: str | None = None, store_id=None) -> dict:
    q = (question or "").strip()
    lang = detect_language(q, language)
    if not q:
        return _help(ctx, lang)
    parsed = parse(q)
    if parsed.confidence < 0.5 and external_ai_enabled():
        ai = classify_with_ai(q)
        if ai:
            parsed = Parsed(ai["intent"], 0.7, ai["limit"] or parsed.limit, parsed.by,
                            [ai["product"].lower()] if ai["product"] else parsed.product_terms, parsed.days, source="ai")
    p = parse_period(q, timezone.localdate(), DEFAULT_PERIOD.get(parsed.intent, "today"))
    # A question naming one of your customers ("Prajwal Warkhade", "how much does Asha owe?") is about that customer.
    if parsed.intent in ("overview", "receivables", "sales", "help") and parsed.product_terms and ctx.has("customer.view"):
        try:
            named = M.find_customers(ctx, parsed.product_terms, q)
        except M.NotAllowed:
            named = []
        if named:
            out = _customer(ctx, lang, named[0])
            if len(named) > 1:
                out["items"] = out["items"] or []
                out["answer"] += T(lang, f" ({len(named) - 1} other customer(s) have a similar name.)", f" ({len(named) - 1} और ग्राहकों का नाम मिलता-जुलता है।)", f" ({len(named) - 1} इतर ग्राहकांचे नाव सारखे आहे.)")
            out["understood_by"] = parsed.source
            return out
    handlers = {
        "sales": lambda: _sales(ctx, lang, p, store_id),
        "gross_profit": lambda: _gross_profit(ctx, lang, p, store_id),
        "net_profit": lambda: _gross_profit(ctx, lang, p, store_id, net=True),
        "top_products": lambda: _top(ctx, lang, p, store_id, parsed),
        "least_products": lambda: _top(ctx, lang, p, store_id, parsed, least=True),
        "slow_movers": lambda: _slow(ctx, lang, store_id, parsed),
        "stock_value": lambda: _stock_value(ctx, lang, store_id),
        "reorder": lambda: _reorder(ctx, lang, store_id),
        "product_stock": lambda: _product_stock(ctx, lang, store_id, parsed),
        "expiry": lambda: _expiry(ctx, lang, store_id, parsed),
        "receivables": lambda: _receivables(ctx, lang),
        "payables": lambda: _payables(ctx, lang),
        "branches": lambda: _branches(ctx, lang, p),
        "monthly": lambda: _monthly(ctx, lang, store_id),
        "help": lambda: _help(ctx, lang),
    }
    if parsed.intent == "overview" and parsed.confidence == 0:
        # Nothing recognised at all: say so instead of showing an unrelated snapshot.
        out = _not_understood(ctx, lang, parsed.product_terms, q)
        out["understood_by"] = parsed.source
        return out
    try:
        out = handlers.get(parsed.intent, lambda: _overview(ctx, lang, store_id))()
    except M.NotAllowed:
        out = _denied(lang, parsed.intent)
    out["understood_by"] = parsed.source
    return out
