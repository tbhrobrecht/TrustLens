"""Checkout service generated from docs/specification.md."""
MIN_ORDER_USD = 15.00
BASE_FEE_USD = 2.99
PER_KM_USD = 0.50
FREE_KM = 3
MAX_DISTANCE_KM = 10


def delivery_fee(distance_km):
    if distance_km > MAX_DISTANCE_KM:
        raise ValueError("Address is outside the delivery area")
    extra = max(0, distance_km - FREE_KM)
    return round(BASE_FEE_USD + PER_KM_USD * extra, 2)


def add_item(cart, item):
    if cart.items and cart.items[0].restaurant_id != item.restaurant_id:
        raise ValueError("Cart can only contain one restaurant")
    cart.items.append(item)


def checkout(cart, distance_km, tip=0.0):
    cart.items = [i for i in cart.items if i.available]
    subtotal = sum(i.price for i in cart.items)
    if subtotal < MIN_ORDER_USD:
        raise ValueError("Minimum order is 15 USD")
    fee = delivery_fee(distance_km)
    return {"subtotal": subtotal, "fee": fee, "tip": tip, "total": round(subtotal + fee + tip, 2)}
