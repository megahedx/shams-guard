"""Terminal-power model. Positive battery current means discharge. Units SI except kW, Ah."""

from dataclasses import dataclass
from math import exp, pi, sin, sqrt


@dataclass
class World:
    hour: float = 12.0
    soc: float = 0.76
    rc: float = 0.0
    temp: float = 39.0
    twin: float = 39.0
    ambient: float = 29.0
    capacity: float = 300.0
    demand: float = 3.35
    sun: float = 920.0
    dust: float = 0.06
    resistance: float = 0.014
    fan: int = 65
    relay: bool = True
    charge: bool = True

    def step(self, faults, dt=1.0):
        if dt <= 0:
            raise ValueError("positive time step required")
        night = "load_shedding" in faults or 21 <= self.hour < 23
        g = 0 if night else self.sun * max(0.0, sin(pi * (self.hour - 6) / 12))
        panel = self.ambient + 0.03 * g
        dust = max(0.56, self.dust) if "pv_soiling" in faults else self.dust
        available = 7 * g / 1000 * (1 - dust) * max(0, 1 - 0.004 * (panel - 25))
        short = "overload_short" in faults
        load = (9.0 if short else self.demand) if self.relay else 0.0
        loss = load * (0.25 / 3.35)
        ocv = 46 + 7 * self.soc - self.rc
        r = (
            max(0.052, self.resistance)
            if "battery_degradation" in faults
            else self.resistance
        )
        # Curtail PV at charge limits, shed unmet demand at discharge limits.
        limit = 3600 * self.capacity / dt
        imin = -min(95.0, (1 - self.soc) * limit) if self.charge else 0.0
        imax = min(ocv / (2 * r), self.soc * limit)
        pv = min(available, load + loss - imin * (ocv - r * imin) / 1000)
        batt = min(load + loss - pv, imax * (ocv - r * imax) / 1000)
        load = (pv + batt) * 3.35 / 3.6
        loss = pv + batt - load
        current = 2000 * batt / (ocv + sqrt(max(0, ocv**2 - 4000 * r * batt)))
        volts = ocv - current * r
        self.soc = min(1.0, max(0.0, self.soc - current / limit))
        self.rc += (0.006 * current - self.rc) * (1 - exp(-dt / 48))

        def heat(t, k):
            equilibrium = self.ambient + (loss * 1000 + 20) / k
            return t + (equilibrium - t) * (1 - exp(-dt * k / 850))

        k = 5 + 0.25 * self.fan
        self.temp = heat(self.temp, 3 if "inverter_overheat" in faults else k)
        self.twin = heat(self.twin, k)
        self.hour = (self.hour + dt / 3600) % 24
        sensor = 99.0 if "sensor_fault" in faults else volts
        features = [sensor, abs(current), self.temp - self.twin, r, g, pv, panel, dust]
        return dict(
            pv=pv,
            batt=batt,
            load=load,
            loss=loss,
            v=sensor,
            i=current,
            g=g,
            panel=panel,
            dust=dust,
            night=night,
            features=features,
        )
