from src.refunds import refund_undelivered


def test_refund_goes_to_store_credit_without_tip(order_with_tip, wallet):
    refund_undelivered(order_with_tip, wallet)
    assert wallet.credit(order_with_tip.customer_id) == order_with_tip.total - order_with_tip.tip
