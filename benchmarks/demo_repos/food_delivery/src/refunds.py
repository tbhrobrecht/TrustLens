"""Cancellation and refund rules."""


def cancel(order):
    if order.status != "placed":
        raise ValueError("Restaurant already accepted the order")
    order.status = "cancelled"


def refund_undelivered(order, wallet):
    amount = order.total - order.tip
    wallet.add_credit(order.customer_id, amount)
    return amount
