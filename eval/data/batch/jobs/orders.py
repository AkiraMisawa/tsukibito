"""Weekly job: suggest what to order."""

from jobs.common import read, write


def suggest(settings):
    ledger = read(settings["ledger"])
    low = [{"item": item, "order_qty": 40} for item, row in ledger.items() if row["boxes"] < 20]
    write("results/orders.csv", low)
