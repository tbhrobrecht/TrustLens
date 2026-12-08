"""Parking garage service generated from docs/specification.md."""
import math
from datetime import timedelta

GRACE = timedelta(minutes=15)
BLOCK_MINUTES = 30
PRICE_PER_BLOCK_EUR = 2
OVERSTAY_MULTIPLIER = 2
CHARGING_SPOT_FINE_EUR = 50


def reserve(driver, spot, start, reservations):
    if any(r.driver_id == driver.id and r.active for r in reservations):
        raise ValueError("Driver already has an active reservation")
    return {"driver": driver.id, "spot": spot.id, "start": start, "release_at": start + GRACE}


def price(minutes_parked, overstay_minutes=0):
    blocks = math.ceil(minutes_parked / BLOCK_MINUTES)
    extra = math.ceil(overstay_minutes / BLOCK_MINUTES) * PRICE_PER_BLOCK_EUR * OVERSTAY_MULTIPLIER
    return blocks * PRICE_PER_BLOCK_EUR + extra


def pay(amount, method):
    if method != "card":
        raise ValueError("Only card payments are accepted")
    return amount


def charging_fine(car, spot):
    return CHARGING_SPOT_FINE_EUR if spot.charging and not car.electric else 0


def close_floor(floor, reservations, free_spots):
    for r in reservations:
        if r.floor == floor:
            r.spot = free_spots.pop()
