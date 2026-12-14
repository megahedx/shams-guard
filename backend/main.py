import asyncio
import json
import os
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StrictBool

from .edge_twin import ATTACKS, FAULTS, METRICS, SCENARIOS, Twin

twin = Twin()
subscribers = set()
mqtt = None


def publish():
    if mqtt and twin.frame["brokerOnline"]:
        mqtt.publish(
            "shams/sys/twin/balance",
            json.dumps(dict(twin.frame["balance"], sampleId=twin.frame["timestamp"])),
            qos=1,
        )
    for queue in subscribers:
        if queue.full():
            queue.get_nowait()
        queue.put_nowait(json.dumps(twin.frame))
    return twin.frame


async def ticker():
    while True:
        await asyncio.sleep(1)
        twin.tick()
        publish()


@asynccontextmanager
async def lifespan(app):
    global mqtt
    if os.getenv("SHAMS_BROKER"):
        import paho.mqtt.client as client

        mqtt = client.Client(
            client.CallbackAPIVersion.VERSION2, client_id="twin", protocol=client.MQTTv5
        )
        mqtt.username_pw_set("twin", os.environ["TWIN_PASSWORD"])
        mqtt.tls_set("/certs/ca.crt")
        mqtt.connect_async(os.environ["SHAMS_BROKER"], 8883)
        mqtt.loop_start()
    task = asyncio.create_task(ticker())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
        if mqtt:
            mqtt.disconnect()
            mqtt.loop_stop()
            mqtt = None


app = FastAPI(lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class Toggle(BaseModel):
    active: StrictBool


class Command(BaseModel):
    loadRelay: StrictBool
    chargeRelay: StrictBool
    fanDutyPct: int = Field(ge=0, le=100, strict=True)


@app.websocket("/ws/live")
async def live(ws: WebSocket):
    await ws.accept()
    q = asyncio.Queue(4)
    subscribers.add(q)
    try:
        await ws.send_json(twin.frame)
        while True:
            await ws.send_text(await q.get())
    except (WebSocketDisconnect, OSError):
        pass
    finally:
        subscribers.discard(q)


@app.get("/api/state")
async def state():
    return dict(twin.frame, history=list(twin.history))


@app.get("/api/history")
async def history():
    return list(twin.history)


@app.post("/api/reset")
async def reset():
    twin.__init__()
    return publish()


@app.post("/api/faults/{fault_type}")
async def fault(fault_type: str, body: Toggle):
    if fault_type not in FAULTS:
        raise HTTPException(404, "Unknown fault")
    twin.fault(fault_type, body.active)
    return publish()


@app.post("/api/attacks/{attack_type}")
async def attack(attack_type: str):
    if attack_type not in ATTACKS:
        raise HTTPException(404, "Unknown attack")
    twin.attack(attack_type)
    return publish()


@app.post("/api/demo/scenario/{name}")
async def demo(name: str):
    if name not in SCENARIOS:
        raise HTTPException(404, "Unknown scenario")
    twin.scenario(name)
    return publish()


@app.post("/api/zones/zA/cmd")
async def cmd(body: Command):
    if not twin.command(body.model_dump()):
        raise HTTPException(409, "Command blocked by broker or security policy")
    return publish()


def change(alarm_id, state):
    for alarm in twin.alarms:
        if alarm["id"] == alarm_id:
            alarm["state"] = state
            return publish()
    raise HTTPException(404, "Unknown alarm")


@app.post("/api/alarms/{alarm_id}/ack")
async def ack(alarm_id: str):
    return change(alarm_id, "acked")


@app.post("/api/alarms/{alarm_id}/shelve")
async def shelve(alarm_id: str):
    return change(alarm_id, "shelved")


@app.get("/api/ml/metrics")
async def metrics():
    return dict(
        METRICS,
        modelName="Decision Tree / depth 7",
        labels=METRICS["classes"],
        inferenceUs=METRICS["latencyUs"],
        confusion=METRICS["confusionMatrix"],
        trainedOn=METRICS["split"],
        limitations=METRICS["limitations"].split(". "),
        perClass=[
            dict(label=k, support=sum(row), **v)
            for (k, v), row in zip(
                METRICS["perClass"].items(), METRICS["confusionMatrix"]
            )
        ],
    )


RESULTS = Path(__file__).with_name("test_results.json")


@app.get("/api/evidence")
async def evidence():
    checks = {
        "F": [
            ("Battery voltage, current and power balance", "physics"),
            ("Temperature and humidity telemetry", "state"),
            ("Fan PWM hysteresis", "fan"),
            ("Overcurrent relay protection", "fault"),
            ("Six-class TinyML inference", "model"),
            ("Offline buffering and recovery", "backfill"),
            ("CoAP bridge and LPP decoding", "flow"),
            ("Authenticated operator commands and lockout", "commands"),
            ("Sustained conservation residual", "spoof"),
            ("OTA integrity and rollback", "ota"),
        ],
        "NF": [
            ("Deterministic scenario outcomes", "scenario"),
            ("One-second telemetry streaming", "stream"),
            ("TLS-only transport policy", "attack"),
            ("Zone isolation", "acl"),
            ("Zone C battery design calculation", "power_budget"),
            ("Traffic and storage projections", "budgets"),
            ("Prototype BOM ceiling", "bom"),
            ("Native C++ model compilation", "native"),
        ],
    }
    results = json.loads(RESULTS.read_text()) if RESULTS.exists() else {}
    rows = [
        dict(
            req=f"REQ-{group}-{i:02}",
            title=title,
            tests=["test_" + name],
            rubric="Simulator or host test only",
            **results.get("test_" + name, dict(status="PENDING", lastRun=None)),
        )
        for group, names in checks.items()
        for i, (title, name) in enumerate(names, 1)
    ]
    items = [
        ("ESP32-WROOM-32E DevKit", 1, 420, "zA"),
        ("ACS758-100B Hall current sensor", 1, 650, "zA"),
        ("10k NTC + 0.1% divider resistors", 1, 45, "zA"),
        ("DHT22 temp/humidity", 1, 180, "zA"),
        ("2-ch opto-isolated relay + 1N4007", 1, 140, "zA"),
        ("SMBJ5.0A TVS + RC filter parts", 1, 35, "zA"),
        ("12 V PWM fan 80 mm", 1, 120, "zA"),
        ('SSD1306 OLED 0.96"', 1, 150, "zA"),
        ("E-stop mushroom switch", 1, 210, "zA"),
        ("PZEM-004T v3 energy meter", 1, 900, "zB"),
        ("ESP32-C3 CoAP gateway", 1, 380, "zB"),
        ("RAK3172 LoRaWAN module", 1, 1150, "zC"),
        ("Pyranometer (photodiode, cal.)", 1, 720, "zC"),
        ("LiFePO4 18650 + 1 W solar cell", 1, 360, "zC"),
        ("IP65 enclosures + glands", 3, 150, "all"),
        ("Cabling, fuses, DIN rail", 1, 940, "all"),
    ]
    return dict(
        rtm=rows,
        bom=[
            dict(item=x, qty=q, unitEgp=p, zone=z, note="Illustrative estimate")
            for x, q, p, z in items
        ],
        protection=[
            dict(
                label="ADC divider at 60 V",
                value="60 × 5.6 / (100 + 5.6) = 3.18 V nominal, before tolerances",
            ),
            dict(label="RC low-pass", value="1 / (2π × 5.30 kΩ × 100 nF) ≈ 300 Hz"),
            dict(label="Nominal DC current", value="3600 W / 48 V = 75 A"),
            dict(
                label="Illustrative design margin",
                value="75 A × 1.25 = 93.75 A. Verify DC breaking capacity and cable rating separately.",
            ),
            dict(
                label="Residual threshold", value="3 × 0.15 kW = 0.45 kW for 3 samples"
            ),
        ],
    )


dist = Path(__file__).resolve().parents[1] / "frontend/dist"
if dist.is_dir():

    class SPA(StaticFiles):
        async def get_response(self, path, scope):
            from starlette.exceptions import HTTPException as Error

            try:
                return await super().get_response(path, scope)
            except Error as e:
                if e.status_code != 404 or path.startswith("api/") or Path(path).suffix:
                    raise
                return await super().get_response("index.html", scope)

    app.mount("/", SPA(directory=dist, html=True))
