"""eSSL / ZKTeco ADMS ("iclock" push) endpoints.

On the machine: Menu > Comm > Cloud Server Setting > Server address = this server, port = its port,
then the machine calls these plain-HTTP URLs on its own. The protocol has no credentials; a machine is
accepted only if an owner registered its serial number in the app. Anything else gets "OK" (so it does
not retry forever) and its data is discarded.
"""

import logging

from django.http import HttpResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt

from apps.accounts.utils import client_ip

from . import services
from .models import BiometricDevice

log = logging.getLogger(__name__)

MAX_BODY = 2 * 1024 * 1024


def _text(body: str) -> HttpResponse:
    return HttpResponse(body, content_type="text/plain")


def _device(request):
    sn = (request.GET.get("SN") or "").strip().upper()
    if not sn:
        return None
    device = (
        BiometricDevice.objects.filter(serial_number=sn, is_active=True, organization__is_active=True)
        .select_related("organization")
        .first()
    )
    if device is None:
        log.info("ADMS request from unregistered machine SN=%s ip=%s", sn, client_ip(request))
        return None
    BiometricDevice.objects.filter(pk=device.pk).update(last_seen_at=timezone.now(), last_ip=client_ip(request))
    return device


@csrf_exempt
def cdata(request):
    device = _device(request)
    sn = request.GET.get("SN", "")
    if request.method == "GET":
        # Handshake: tell the machine to push attendance logs in real time.
        return _text(
            f"GET OPTION FROM: {sn}\n"
            "ATTLOGStamp=None\n"
            "OPERLOGStamp=9999\n"
            "ATTPHOTOStamp=None\n"
            "ErrorDelay=30\n"
            "Delay=10\n"
            "TransTimes=00:00;14:05\n"
            "TransInterval=1\n"
            "TransFlag=TransData AttLog\n"
            "Realtime=1\n"
            "Encrypt=None\n"
        )
    if device is None or len(request.body) > MAX_BODY:
        return _text("OK")
    if request.GET.get("table") == "ATTLOG":
        count = services.ingest_attlog(device, request.body.decode("utf-8", errors="ignore"))
        return _text(f"OK: {count}")
    return _text("OK")  # OPERLOG, user info, photos: not needed


@csrf_exempt
def getrequest(request):
    _device(request)
    return _text("OK")  # no commands for the machine


@csrf_exempt
def devicecmd(request):
    return _text("OK")
