"""Run from any directory. Train on independent plants and evaluate shifted plants."""

import ctypes
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.tree import DecisionTreeClassifier

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent))
from backend.physics_world import World

classes = "NORMAL PV_SOILING INVERTER_OVERHEAT BATTERY_DEGRADATION OVERLOAD_SHORT SENSOR_FAULT".split()
rng = np.random.default_rng(411)


def plants(n, test):
    rows, labels = [], []
    u = rng.uniform
    for i, label in enumerate(classes):
        for _ in range(n):
            w = World(
                hour=u(7, 23),
                soc=u(0.25, 0.94),
                ambient=u(35, 41) if test else u(20, 34),
                capacity=u(310, 350) if test else u(230, 305),
                sun=u(680, 1100),
                demand=u(2.6, 4.5),
                dust=u(0.02, 0.22),
                resistance=u(0.009, 0.023),
            )
            w.temp = w.twin = w.ambient + u(3, 17)
            w.step(set(), u(15, 150))
            faults = {label.lower()}
            if i == 1:
                w.dust = u(0.42, 0.8)
            if i == 3:
                w.resistance = u(0.042, 0.062)
            f = w.step(faults, u(5, 260) if i != 4 else 0.1)["features"]
            rows.append(
                np.array(f) + rng.normal(0, [0.15, 0.6, 1, 0.006, 12, 0.04, 0.3, 0.065])
            )
            labels.append(i)
    return np.asarray(rows, dtype=np.float32), np.array(labels)


x, y = plants(1100, False)
xt, yt = plants(350, True)
tree = DecisionTreeClassifier(max_depth=7, min_samples_leaf=12, random_state=411).fit(
    x, y
)
pred = tree.predict(xt)
report = classification_report(yt, pred, target_names=classes, output_dict=True)
t = tree.tree_
nodes = []
for j in range(t.node_count):
    probs = t.value[j, 0] / t.value[j, 0].sum()
    nodes.append(
        [
            int(t.feature[j]),
            float(t.threshold[j]),
            int(t.children_left[j]),
            int(t.children_right[j]),
            int(probs.argmax()),
            float(probs.max()),
        ]
    )
(ROOT / "tree.json").write_text(json.dumps(nodes))
header = (
    """#pragma once
// Battery V, abs(A), inverter C minus thermal twin C, R0 ohms,
// irradiance W/m2, PV kW, panel C, soiling fraction.
namespace shams {
static const char* const labels[] = {"""
    + ",".join(map(json.dumps, classes))
    + """};
struct Node { float split, confidence; short left,right; signed char feature,label; };
static const Node nodes[] = {
"""
)
for f, s, l, r, c, p in nodes:
    header += f"{{{s}f,{p}f,{l},{r},{f},{c}}},\n"
header += """};
inline int predict(const float* x, float* confidence=nullptr) {
    const Node *n=nodes;
    while(n->feature>=0) n=nodes+(x[n->feature]<=n->split?n->left:n->right);
    if(confidence) *confidence=n->confidence;
    return n->label;
}
}
"""
(ROOT / "generated_tinyml_model.h").write_text(header)
with tempfile.TemporaryDirectory() as d:
    src = Path(d) / "test.cpp"
    src.write_text(
        '#include "generated_tinyml_model.h"\nextern "C" int run(float*x){return shams::predict(x);}'
    )
    subprocess.run(
        [
            "g++",
            "-O2",
            "-shared",
            "-fPIC",
            "-I",
            str(ROOT),
            str(src),
            "-o",
            d + "/model.so",
        ],
        check=True,
    )
    run = ctypes.CDLL(d + "/model.so").run
    run.argtypes = [ctypes.c_void_p]
    ptrs = [a.ctypes.data for a in xt]
    start = time.perf_counter_ns()
    for _ in range(25):
        out = [run(p) for p in ptrs]
    latency = (time.perf_counter_ns() - start) / 25000 / len(ptrs)
    assert np.array_equal(out, pred)
metrics = dict(
    classes=classes,
    accuracy=report["accuracy"],
    macroF1=report["macro avg"]["f1-score"],
    perClass={
        c: dict(
            precision=report[c]["precision"],
            recall=report[c]["recall"],
            f1=report[c]["f1-score"],
        )
        for c in classes
    },
    confusionMatrix=confusion_matrix(yt, pred).tolist(),
    flashBytes=16 * len(nodes) + sum(len(c) + 5 for c in classes) + 256,
    ramBytes=64,
    latencyUs=latency,
    trainSamples=len(x),
    testSamples=len(xt),
    split="Train 20-34 C / 230-305 Ah. Test 35-41 C / 310-350 Ah. Independent plants, seed 411.",
    limitations="Synthetic single faults only. R0 and dust assume calibrated estimates. Fault magnitudes overlap little. No field validation. Flash and RAM estimates exclude runtime. Latency measured on host via ctypes including call overhead, not ESP32.",
)
(ROOT / "metrics.json").write_text(json.dumps(metrics, indent=2))
print(metrics)
