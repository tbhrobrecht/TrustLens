import pytest

from src.checkout import checkout, delivery_fee


def test_fee_for_five_km():
    assert delivery_fee(5) == 3.99


def test_far_addresses_are_rejected():
    with pytest.raises(ValueError):
        delivery_fee(12)


def test_small_orders_are_rejected(cart_worth_10_usd):
    with pytest.raises(ValueError):
        checkout(cart_worth_10_usd, 2)
