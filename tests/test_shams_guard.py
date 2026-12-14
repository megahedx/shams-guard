import hashlib

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient

from backend.edge_twin import FAULTS, ML, SCENARIOS, Twin
from backend.main import app
from backend.physics_world import World
from backend.security_engine import CLIENTS, Gate, encode


@pytest.fixture
def api():
    with TestClient(app) as c:
        c.post("/api/reset")
        yield c


def test_state(api):
    state = api.get("/api/state").json()
    assert set(state["zones"]) == {"zA", "zB", "zC"}
    assert {"tAmbientC", "tInverterC", "humidityPct"} <= state["zones"]["zA"].keys()
    assert state["history"] == api.get("/api/history").json()
    assert state["zones"]["zA"]["tinymlClass"] == "NORMAL"
    assert len(api.get("/api/evidence").json()["rtm"]) == 18
    assert (
        api.options(
            "/api/state",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "GET",
            },
        ).headers["access-control-allow-origin"]
        == "*"
    )


@pytest.mark.parametrize("fault", FAULTS)
def test_fault(api, fault):
    path = "/api/faults/" + fault
    s = api.post(path, json={"active": True}).json()
    assert fault in s["activeFaults"]
    a = s["zones"]["zA"]
    if fault == "broker_outage":
        assert not s["brokerOnline"] and a["bufferedCount"] == 1
    elif fault == "load_shedding":
        assert s["loadShedding"] and a["pBattKw"] == pytest.approx(3.6)
    else:
        assert a["tinymlClass"] == fault.upper()
    if fault == "overload_short":
        assert not a["loadRelay"]
        assert not api.post(
            "/api/zones/zA/cmd",
            json=dict(loadRelay=True, chargeRelay=False, fanDutyPct=0),
        ).json()["zones"]["zA"]["loadRelay"]
    assert fault not in api.post(path, json={"active": False}).json()["activeFaults"]


@pytest.mark.parametrize(
    "name,code",
    [
        ("anonymous_connect", "DENY_CONNACK_0x87"),
        ("plaintext_1883", "BLOCK_PORT_1883"),
        ("acl_cross_zone", "DENY_ACL_0x87"),
        ("replay_packet", "DENY_REPLAY"),
        ("hmac_tamper", "DENY_HMAC"),
        ("unsigned_ota", "DENY_UNSIGNED_OTA"),
    ],
)
def test_attack(api, name, code):
    s = api.post("/api/attacks/" + name).json()
    assert s["packets"][0]["verdict"] == code and s["zones"]["zA"]["loadRelay"]
    assert name in s["activeAttacks"]
    assert not api.post("/api/reset").json()["activeAttacks"]


def test_spoof(api):
    with api.websocket_connect("/ws/live") as ws:
        ws.receive_json()
        s = api.post("/api/attacks/authenticated_spoof").json()
        assert s["balance"]["residualKw"] == pytest.approx(2.45)
        assert s["zones"]["zB"]["trusted"]
        assert any(
            p["zone"] == "zB" and p["hmacValid"] and p["verdict"] == "ALLOW"
            for p in s["packets"][:3]
        )
        for _ in range(4):
            s = ws.receive_json()
            if s["balance"]["physicsViolation"]:
                break
        assert s["balance"]["violationDurationS"] == 3
        b = s["zones"]["zB"]
        assert (
            b["revoked"]
            and not b["trusted"]
            and b["pLoadUsedKw"] == pytest.approx(3.35)
        )
        assert (
            s["zones"]["zA"]["loadRelay"]
            and s["alarms"][0]["code"] == "PHYSICS_VIOLATION_SPOOF"
        )
        assert not api.post("/api/reset").json()["zones"]["zB"]["revoked"]


def test_alarms(api):
    for _ in range(4):
        s = api.post("/api/attacks/replay_packet").json()
    assert len(s["alarms"]) == 1
    for action, state in [("ack", "acked"), ("shelve", "shelved")]:
        assert (
            api.post("/api/alarms/ALM-001/" + action).json()["alarms"][0]["state"]
            == state
        )


def test_commands(api):
    cmd = dict(loadRelay=False, chargeRelay=False, fanDutyPct=92)
    s = api.post("/api/zones/zA/cmd", json=cmd).json()
    assert (
        cmd.items() <= s["zones"]["zA"].items() and s["zones"]["zB"]["pLoadTrueKw"] == 0
    )


@pytest.mark.parametrize("name", SCENARIOS)
def test_scenario(api, name):
    s = api.post("/api/demo/scenario/" + name).json()
    assert {
        "nominal_day": not s["activeFaults"],
        "load_shedding_night": s["loadShedding"],
        "climax_spoof_attack": s["balance"]["physicsViolation"],
        "broker_outage_recovery": s["backfilledCount"] == 8,
        "dust_storm_soiling": s["zones"]["zC"]["soilingIndex"] > 0.5,
    }[name]


def test_backfill():
    t = Twin()
    t.fault("broker_outage", True)
    assert t.packets[0]["verdict"] == "LWT_OFFLINE"
    soc = t.world.soc
    for _ in range(124):
        t.tick()
    assert t.world.soc != soc and len(t.offline) == 120 and t.dropped == 5
    t.fault("broker_outage", False)
    assert not t.offline and t.backfilled == 120
    assert all(p["verdict"] == "ALLOW" for p in t.packets)
    assert t.gate.last["zA_dev"] == t.seq


@pytest.mark.parametrize("soc", [0, 0.35, 1])
def test_physics(soc):
    w = World(soc=soc, hour=0)
    for _ in range(1440):
        before = w.soc
        f = w.step(set(), 60)
        assert f["pv"] + f["batt"] == pytest.approx(f["load"] + f["loss"])
        assert f["batt"] == pytest.approx(f["v"] * f["i"] / 1000)
        assert 0 <= w.soc <= 1 and w.soc == pytest.approx(before - f["i"] / 18000)


def test_model(api):
    m = api.get("/api/ml/metrics").json()
    assert m["accuracy"] > 0.9 and m["macroF1"] > 0.9 and len(m["perClass"]) == 6
    cm = m["confusionMatrix"]
    assert len(cm) == 6 and all(len(row) == 6 for row in cm)
    assert sum(row[i] for i, row in enumerate(cm)) / m["testSamples"] == m["accuracy"]
    assert (ML / "generated_tinyml_model.h").exists() and m["latencyUs"] > 0


def test_acl():
    g = Gate()
    for c, t in CLIENTS.items():
        for other in CLIENTS:
            assert g.acl(other, t + "/telemetry") == (other == c)
        assert g.acl("dash_ro", t + "/status", False) and not g.acl(
            "dash_ro", t + "/status"
        )
        assert g.acl("edge_nodered", t + "/cmd") == (c != "zC_lns")
    assert not g.acl("zA_dev", "shams/zA/inv01/#")
    for r in (0.46, 0.46, 0.45, 0.46, 0.46):
        assert not g.residual(r)
    assert g.residual(0.46) and not g.acl("zB_gw", CLIENTS["zB_gw"] + "/telemetry")


def test_ota():
    key = Ed25519PrivateKey.generate()
    g = Gate()
    g.ota_key = key.public_key()
    manifest = {"version": 1, "sha256": hashlib.sha256(b"ok").hexdigest()}
    sig = key.sign(encode(manifest))
    assert g.ota(b"ok", manifest, sig) and not g.ota(b"bad", manifest, sig)
    assert not g.ota(b"ok", manifest, b"")
    assert not g.ota(b"ok", manifest, sig, current_version=1)


def test_stream(api):
    with api.websocket_connect("/ws/live") as ws:
        s = ws.receive_json()
        assert s["type"] == "tick" and "history" not in s
        assert ws.receive_json()["zones"]["zA"]["seq"] > s["zones"]["zA"]["seq"]
        api.post("/api/faults/pv_soiling", json={"active": True})
        assert ws.receive_json()["activeFaults"] == ["pv_soiling"]


def test_retention():
    t = Twin()
    for _ in range(160):
        t.tick()
    assert len(t.history) == 120 and len(t.packets) == 100


def test_validation(api):
    for path in ["attacks/bad", "faults/bad", "demo/scenario/bad", "alarms/bad/ack"]:
        assert api.post("/api/" + path, json={"active": True}).status_code == 404
    assert (
        api.post(
            "/api/zones/zA/cmd",
            json=dict(loadRelay=True, chargeRelay=True, fanDutyPct=101),
        ).status_code
        == 422
    )


def test_budgets(api):
    b = api.get("/api/state").json()["budgets"]
    assert b["measured"]["projectedKbPerDay"] == pytest.approx(
        b["measured"]["bytesPerSec"] * 86.4
    )
    assert (
        sum(x["qty"] * x["unitEgp"] for x in api.get("/api/evidence").json()["bom"])
        == b["designed"]["bomTotalEgp"]
    )


def test_flow():
    import subprocess
    from pathlib import Path

    subprocess.run(["node", str(Path(__file__).with_name("flow_check.js"))], check=True)


def test_fan():
    t = Twin()
    for temp, expected in [(38, 0), (42, 0), (45, 35), (65, 100), (42, 100), (38, 0)]:
        t.world.temp = temp
        t.tick()
        assert t.world.fan == expected


def test_native(tmp_path):
    import subprocess

    from backend.edge_twin import ML

    source = tmp_path / "model.cpp"
    source.write_text(
        '#include "generated_tinyml_model.h"\nint main(){float f[]={51,40,0,.014,920,5.4,57,.06};return shams::predict(f);}'
    )
    subprocess.run(
        [
            "g++",
            "-std=c++11",
            "-I",
            str(ML),
            str(source),
            "-o",
            str(tmp_path / "model"),
        ],
        check=True,
    )
    subprocess.run([str(tmp_path / "model")], check=True)


def test_bom(api):
    assert (
        sum(
            item["qty"] * item["unitEgp"]
            for item in api.get("/api/evidence").json()["bom"]
        )
        <= 7500
    )


def test_power_budget(api):
    # Check the design target and corresponding average-current ceiling, not field endurance.
    months = api.get("/api/state").json()["budgets"]["designed"]["zCBatteryLifeMonths"]
    assert months >= 36 and 3000 / (months * 365.25 / 12 * 24) < 0.11


def test_command_policy(api):
    cmd = {"loadRelay": False, "chargeRelay": True, "fanDutyPct": 50}
    s = api.post("/api/zones/zA/cmd", json=cmd).json()
    assert any(
        p["topic"].endswith("/cmd") and p["hmacValid"] and p["verdict"] == "ALLOW"
        for p in s["packets"]
    )
    api.post("/api/faults/broker_outage", json={"active": True})
    assert api.post("/api/zones/zA/cmd", json=cmd).status_code == 409
