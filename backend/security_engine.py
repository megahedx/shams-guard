"""Local broker policy simulator. Keys and replay state live for one twin session."""

import hashlib
import hmac
import json
import secrets

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

CLIENTS = {
    "zA_dev": "shams/zA/inv01",
    "zB_gw": "shams/zB/meter01",
    "zC_lns": "shams/zC/pv01",
}
SYS = {"shams/sys/security/events", "shams/sys/twin/balance"}
WRITES = {
    c: {f"{base}/{x}" for x in ["telemetry", "status", "alarm"]}
    for c, base in CLIENTS.items()
}
WRITES["zA_dev"].add(CLIENTS["zA_dev"] + "/state")
COMMANDS = {base + "/cmd" for c, base in CLIENTS.items() if c != "zC_lns"}
READABLE = set.union(*WRITES.values(), SYS)
WRITES.update(edge_nodered=SYS | COMMANDS, dash_ro=set())


def encode(data):
    return json.dumps(
        data, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode()


class Gate:
    def __init__(self):
        self.keys = {c: secrets.token_bytes(32) for c in WRITES}
        self.last = {}
        self.revoked = set()
        self.ota_key = Ed25519PrivateKey.generate().public_key()
        self.duration = 0

    def acl(self, c, topic, write=True):
        if c not in WRITES or c in self.revoked:
            return False
        if write:
            return topic in WRITES[c]
        if c in ("edge_nodered", "dash_ro"):
            return topic in READABLE
        return topic in COMMANDS and topic == CLIENTS[c] + "/cmd"

    def sign(self, c, topic, seq, payload):
        return hmac.digest(self.keys[c], encode([c, topic, seq, payload]), "sha256")

    def verify(self, c, topic, seq, payload, mac, tls=True):
        if not tls:
            return "BLOCK_PORT_1883"
        if c not in self.keys:
            return "DENY_CONNACK_0x87"
        if c in self.revoked:
            return "DENY_REVOKED"
        if not self.acl(c, topic):
            return "DENY_ACL_0x87"
        if not hmac.compare_digest(self.sign(c, topic, seq, payload), mac):
            return "DENY_HMAC"
        if type(seq) != int or seq <= self.last.get(c, 0):
            return "DENY_REPLAY"
        self.last[c] = seq
        return "ALLOW"

    def ota(self, image, manifest, signature, current_version=0):
        try:
            self.ota_key.verify(signature, encode(manifest))
            if (
                type(manifest.get("version")) != int
                or manifest["version"] <= current_version
            ):
                return False
            return hmac.compare_digest(
                hashlib.sha256(image).hexdigest(), manifest["sha256"]
            )
        except (InvalidSignature, KeyError, ValueError, TypeError):
            return False

    def residual(self, kw):
        self.duration = self.duration + 1 if abs(kw) > 0.45 else 0
        if self.duration >= 3:
            self.revoked.add("zB_gw")
        return "zB_gw" in self.revoked
