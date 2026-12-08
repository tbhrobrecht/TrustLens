from src.garage import charging_fine, price


def test_started_block_is_billed():
    assert price(31) == 4


def test_overstay_is_double():
    assert price(30, overstay_minutes=30) == 6


def test_petrol_car_in_charging_spot(petrol_car, charging_spot):
    assert charging_fine(petrol_car, charging_spot) == 50
