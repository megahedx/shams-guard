"""Internal-only webhook with a fixed command and no user-controlled arguments."""

import hmac
import os
import subprocess
from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/disable/zB_gw":
            return self.send_error(404)
        if not hmac.compare_digest(
            self.headers.get("Authorization", ""),
            "Bearer " + os.environ["REVOCATION_TOKEN"],
        ):
            return self.send_error(403)
        try:
            subprocess.run(
                [
                    "mosquitto_ctrl",
                    "--cafile",
                    "/certs/ca.crt",
                    "-h",
                    "mosquitto",
                    "-p",
                    "8883",
                    "-u",
                    "admin",
                    "-P",
                    os.environ["ADMIN_PASSWORD"],
                    "dynsec",
                    "disableClient",
                    "zB_gw",
                ],
                check=True,
                timeout=8,
            )
        except subprocess.SubprocessError:
            return self.send_error(502)
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"zB_gw disabled")


HTTPServer(("", 8080), Handler).serve_forever()
