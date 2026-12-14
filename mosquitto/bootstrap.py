"""Provision Mosquitto 2.0 dynsec. Passwords come from environment, never from flows."""

import base64
import hashlib
import json
import os
import secrets
import sys
from pathlib import Path

zones = {"zA_dev": "zA/inv01", "zB_gw": "zB/meter01", "zC_lns": "zC/pv01"}
write = {
    u: ["shams/" + z + "/" + s for s in ["telemetry", "alarm", "status"]]
    for u, z in zones.items()
}
write["zA_dev"].append("shams/zA/inv01/state")
read = {u: ["shams/" + z + "/cmd"] if u != "zC_lns" else [] for u, z in zones.items()}
cmd = sum(read.values(), [])
events = "shams/sys/security/events"
balance = "shams/sys/twin/balance"
read["edge_nodered"] = read["dash_ro"] = sum(write.values(), []) + [events, balance]
write.update(edge_nodered=cmd + [events], dash_ro=[], twin=[balance])
read["admin"] = write["admin"] = ["$CONTROL/dynamic-security/#"]
if sys.argv[1] == "acl":
    print(
        "# Standalone ACL alternative. Production uses equivalent dynsec roles.\n# %u is restricted to the client-specific diagnostics namespace.\npattern read shams/private/%u/status"
    )
    for u, topics in write.items():
        print("\nuser", u)
        for t in topics:
            print("topic write", t)
        for t in read.get(u, []):
            print("topic read", t)
    sys.exit()
path = Path(sys.argv[1])
if path.exists():
    sys.exit()


def enc(b):
    return base64.b64encode(b).decode()


roles = []
clients = []
for user, topics in write.items():
    salt = secrets.token_bytes(12)
    iterations = 100000
    password = os.environ[user.upper() + "_PASSWORD"].encode()
    if len(password) < 16:
        raise ValueError("Use long unique passwords for " + user)
    key = hashlib.pbkdf2_hmac("sha512", password, salt, iterations)
    clients.append(
        dict(
            username=user,
            password=enc(key),
            salt=enc(salt),
            iterations=iterations,
            roles=[dict(rolename=user)],
        )
    )
    rules = [dict(acltype="publishClientSend", topic=t, allow=True) for t in topics]
    for topic in read.get(user, []):
        for kind in ["subscribePattern", "publishClientReceive"]:
            rules.append(dict(acltype=kind, topic=topic, allow=True))
    roles.append(dict(rolename=user, acls=rules))
path.write_text(
    json.dumps(
        dict(
            clients=clients,
            roles=roles,
            defaultACLAccess=dict(
                publishClientSend=False,
                publishClientReceive=False,
                subscribe=False,
                unsubscribe=True,
            ),
        )
    )
)
path.chmod(0o600)
