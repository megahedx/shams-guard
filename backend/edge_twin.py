import json
import math
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path

from .physics_world import World
from .security_engine import CLIENTS, Gate, encode

ML = Path(__file__).resolve().parents[1] / "ml"
METRICS = json.loads((ML / "metrics.json").read_text())
TREE = json.loads((ML / "tree.json").read_text())
FAULTS = "load_shedding pv_soiling inverter_overheat battery_degradation overload_short broker_outage sensor_fault".split()
ATTACKS = "anonymous_connect plaintext_1883 acl_cross_zone replay_packet hmac_tamper authenticated_spoof unsigned_ota".split()
SCENARIOS = "nominal_day load_shedding_night climax_spoof_attack broker_outage_recovery dust_storm_soiling".split()
DESIGN = dict(
    dataKbPerDay=1420.0,
    storageMbPerYear=518.0,
    zCBatteryLifeMonths=38.4,
    bomTotalEgp=6850,
)


def now():
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def classify(x):
    node = TREE[0]
    while node[0] >= 0:
        node = TREE[node[2] if x[node[0]] <= node[1] else node[3]]
    return METRICS["classes"][node[4]], node[5]


class Twin:
    def __init__(self):
        self.world = World()
        self.gate = Gate()
        self.history = deque(maxlen=120)
        self.packets = deque(maxlen=100)
        self.offline = deque(maxlen=120)
        self.alarms = []
        self.faults = set()
        self.attacks = set()
        self.seq = self.count = self.alarm_id = self.up = 0
        self.backfilled = self.dropped = 0
        self.manual_fan = False
        self.requested_relay = True
        self.captured = None
        self.tick()

    def alarm(self, code, detail, zone="zA", critical=False):
        if any(a["code"] == code for a in self.alarms):
            return
        self.alarm_id += 1
        self.alarms.insert(
            0,
            dict(
                id=f"ALM-{self.alarm_id:03}",
                severity="critical" if critical else "warning",
                zone=zone,
                code=code,
                title="Energy Conservation Violation / Meter Spoof"
                if code == "PHYSICS_VIOLATION_SPOOF"
                else code.replace("_", " ").title(),
                detail=detail,
                state="active",
                timestamp=now(),
                rubricTag="Ch.8 Security (10)"
                if zone == "zB" or code.startswith(("BLOCK", "DENY"))
                else "Edge control",
            ),
        )
        del self.alarms[50:]

    def packet(self, c, topic, n, data, mac, tls=True, override=None, stamp=None):
        start = time.perf_counter_ns()
        verdict = override or self.gate.verify(c, topic, n, data, mac, tls)
        latency = (time.perf_counter_ns() - start) / 1e6
        self.count += 1
        raw = encode(data)
        self.packets.appendleft(
            dict(
                id=f"PKT-{self.count}",
                timestamp=stamp or now(),
                zone=topic.split("/")[1],
                clientId=c,
                topic=topic,
                protocol={"zB_gw": "CoAP -> MQTT", "zC_lns": "LoRaWAN -> MQTT"}.get(
                    c, "MQTT/TLS" if tls else "TCP"
                ),
                qos=int(not topic.endswith("telemetry")),
                retain=topic.endswith(("status", "state")),
                bytes=len(raw) + len(topic) + len(mac),
                latencyMs=latency,
                seq=n,
                hmacValid=bool(mac) and verdict != "DENY_HMAC",
                verdict=verdict,
                payloadPreview=raw.decode()[:300],
            )
        )
        return verdict

    def attack(self, name):
        self.attacks.add(name)
        if name == "authenticated_spoof":
            self.faults.add("load_shedding")
            self.world.hour = 21 + 40 / 60
            self.tick()
            return
        c, t, n, p, m = self.captured
        if name == "anonymous_connect":
            c, m = "anonymous", b""
        if name == "acl_cross_zone":
            c, t, p = "zC_lns", CLIENTS["zA_dev"] + "/cmd", {"loadRelay": False}
            m = self.gate.sign(c, t, n, p)
        if name == "hmac_tamper":
            raw = bytearray(encode(p))
            idx = next(i for i, v in enumerate(raw) if 49 <= v <= 56)
            raw[idx] ^= 1
            p = json.loads(raw)
        override = None
        if name == "unsigned_ota":
            c, t, p, m = (
                "edge_nodered",
                CLIENTS["zA_dev"] + "/cmd",
                {"version": "untrusted"},
                b"",
            )
            if not self.gate.ota(b"", p, b""):
                override = "DENY_UNSIGNED_OTA"
        verdict = self.packet(c, t, n, p, m, name != "plaintext_1883", override)
        self.alarm(verdict, name, t.split("/")[1])
        self.refresh()

    def fault(self, name, active):
        if active:
            self.faults.add(name)
        else:
            self.faults.discard(name)
        if name == "load_shedding":
            self.world.hour = 21 + 40 / 60 if active else 12
        if name == "inverter_overheat" and active:
            for _ in range(180):
                self.world.step(self.faults)
        if name == "overload_short" and not active:
            self.world.relay = self.requested_relay
        if not active:
            self.alarms[:] = [a for a in self.alarms if a["code"] != name.upper()]
        if active:
            self.alarm(
                name.upper(),
                "Injected fault / " + name.replace("_", " "),
                "zC" if name == "pv_soiling" else "zA",
                name in ("overload_short", "inverter_overheat"),
            )
        self.tick()

    def scenario(self, name):
        self.__init__()
        if name == "load_shedding_night":
            self.fault("load_shedding", True)
        if name == "dust_storm_soiling":
            self.fault("pv_soiling", True)
        if name == "climax_spoof_attack":
            self.attack("authenticated_spoof")
            self.tick()
            self.tick()
        if name == "broker_outage_recovery":
            self.fault("broker_outage", True)
            for _ in range(7):
                self.tick()
            self.fault("broker_outage", False)

    def refresh(self):
        self.frame.update(
            activeFaults=sorted(self.faults),
            activeAttacks=sorted(self.attacks),
            packets=list(self.packets)[:32],
            alarms=self.alarms,
        )

    def transmit(self, row, stamp=None):
        accepted = set()
        for msg in row:
            verdict = self.packet(*msg, stamp=stamp)
            if verdict == "ALLOW":
                accepted.add(msg[0])
                if msg[0] == "zA_dev":
                    self.captured = msg
        return accepted

    def command(self, payload):
        c, topic, n = "edge_nodered", CLIENTS["zA_dev"] + "/cmd", self.seq + 1
        if "broker_outage" in self.faults:
            return False
        signature = self.gate.sign(c, topic, n, payload)
        if self.packet(c, topic, n, payload, signature) != "ALLOW":
            return False
        self.requested_relay = payload["loadRelay"]
        self.world.relay = self.requested_relay and "overload_short" not in self.faults
        self.world.charge = payload["chargeRelay"]
        self.manual_fan = True
        self.world.fan = payload["fanDutyPct"]
        self.tick()
        return True

    def tick(self):
        self.seq += 1
        n = self.seq
        w = self.world
        online = "broker_outage" not in self.faults
        self.up += online
        stamp = now()
        if not self.manual_fan:
            if w.temp >= 45:
                w.fan = min(100, round(35 + 3.25 * (w.temp - 45)))
            elif w.temp <= 38:
                w.fan = 0
        f = w.step(self.faults)
        label, conf = classify(f["features"])
        if "overload_short" in self.faults:
            w.relay = False
        pv, batt, load, loss = f["pv"], f["batt"], f["load"], f["loss"]
        estimated = pv + batt - loss
        reported = 0.9 if "authenticated_spoof" in self.attacks else load
        residual = estimated - reported
        data = [
            dict(v=f["v"], i=f["i"], soc=w.soc * 100, t_inv=w.temp),
            dict(pLoadReportedKw=reported),
            dict(pPvKw=pv, irradianceWm2=f["g"]),
        ]
        row = []
        for c, p in zip(CLIENTS, data):
            t = CLIENTS[c] + "/telemetry"
            row.append((c, t, n, p, self.gate.sign(c, t, n, p)))
        if online:
            while self.offline:
                old, when = self.offline.popleft()
                self.transmit(old, when)
                self.backfilled += 1
            accepted = self.transmit(row)
        else:
            accepted = set()
            if len(self.offline) == self.offline.maxlen:
                self.dropped += 1
            if not self.offline:
                self.packet(
                    "zA_dev",
                    CLIENTS["zA_dev"] + "/status",
                    n,
                    "offline",
                    b"",
                    override="LWT_OFFLINE",
                )
            self.offline.append((row, stamp))
        if accepted == set(CLIENTS):
            if self.gate.residual(residual):
                self.alarm(
                    "PHYSICS_VIOLATION_SPOOF",
                    f"Reported {reported:.2f} kW vs estimated {estimated:.2f} kW. Residual {residual:.2f} kW exceeded 3σ for 3 s. zB_gw revoked.",
                    "zB",
                    True,
                )
                self.packet(
                    "edge_nodered",
                    "shams/sys/security/events",
                    n,
                    {"disableClient": "zB_gw"},
                    b"",
                    override="REVOKED",
                )
        elif not self.gate.revoked:
            self.gate.duration = 0
        revoked = "zB_gw" in self.gate.revoked
        trusted = "zB_gw" in accepted and not revoked
        used = reported if trusted else estimated
        status = "online" if online else "offline"
        common = dict(seq=n, status=status, hmacValid=True)
        a = dict(
            common,
            id="zA",
            name="Battery & Inverter Room",
            protocol="Wi-Fi + MQTT/TLS",
            rssi=-54,
            batteryV=f["v"],
            batteryI=f["i"],
            socPct=w.soc * 100,
            pBattKw=batt,
            tInverterC=w.temp,
            tAmbientC=w.ambient,
            humidityPct=58.0,
            loadRelay=w.relay,
            chargeRelay=w.charge,
            fanDutyPct=0 if "inverter_overheat" in self.faults else w.fan,
            bufferedCount=len(self.offline),
            tinymlClass=label,
            tinymlConfidence=conf,
            tinymlLatencyUs=METRICS["latencyUs"],
            autonomyHours=max(0, w.soc - 0.1)
            * w.capacity
            * 48
            / 1000
            / max(0.1, used + loss),
        )
        b = dict(
            common,
            id="zB",
            name="Load Center & Metering Cabinet",
            protocol="CoAP -> MQTT Bridge",
            pLoadReportedKw=reported,
            pLoadTrueKw=load,
            pLoadEstimatedKw=estimated,
            pLoadUsedKw=used,
            voltageAcV=228.4,
            freqHz=50.01,
            powerFactor=0.94,
            trusted=trusted,
            revoked=revoked,
        )
        if revoked:
            b["status"] = "revoked"
        c = dict(
            common,
            id="zC",
            name="Remote PV Array Field",
            protocol="LoRaWAN Class A (EU868)",
            irradianceWm2=f["g"],
            pPvKw=pv,
            tPanelC=f["panel"],
            soilingIndex=f["dust"],
            batteryMv=3890,
            sf=9,
            airtimeMs=205.8,
            dutyCyclePct=0.023,
            payloadBytes=11,
        )
        balance = dict(
            pPvKw=pv,
            pBattKw=batt,
            pLoadReportedKw=reported,
            pLossKw=loss,
            residualKw=residual,
            residualPct=100 * abs(residual) / max(0.01, estimated),
            sigmaThresholdKw=0.45,
            physicsViolation=revoked,
            violationDurationS=self.gate.duration,
        )
        self.history.append(
            dict(
                t=stamp,
                pPvKw=pv,
                pBattKw=batt,
                pLoadReportedKw=reported,
                pLoadTrueKw=load,
                tInverterC=w.temp,
                tInverterTwinC=w.twin,
                socPct=w.soc * 100,
                residualKw=residual,
            )
        )
        recent = [
            p for p in self.packets if p["seq"] > n - 30 and p["verdict"] == "ALLOW"
        ]
        seconds = min(30, n)
        rate = sum(p["bytes"] for p in recent) / seconds
        times = sorted(p["latencyMs"] for p in recent) or [0.0]
        measured = dict(
            msgPerSec=len(recent) / seconds,
            bytesPerSec=rate,
            projectedKbPerDay=rate * 86.4,
            uptimePct=100 * self.up / n,
            p50LatencyMs=times[len(times) // 2],
            p95LatencyMs=times[math.ceil(len(times) * 0.95) - 1],
        )
        self.frame = dict(
            type="tick",
            timestamp=stamp,
            simTime=f"{int(w.hour):02}:{int(w.hour * 60) % 60:02}",
            loadShedding=f["night"],
            brokerOnline=online,
            zones=dict(zA=a, zB=b, zC=c),
            balance=balance,
            budgets=dict(designed=DESIGN, measured=measured),
            backfilledCount=self.backfilled,
            droppedCount=self.dropped,
        )
        self.refresh()
