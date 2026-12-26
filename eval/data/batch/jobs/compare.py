"""Nightly job: compare the ledger with the shelves."""

from jobs.common import read, write


def compare(settings):
    shelf = read(settings["shelf"])
    ledger = read(settings["ledger"])
    rows = []
    for item, counted in shelf.items():
        rows.append({
            "item": item,
            "adj_qty": counted["boxes"] - ledger[item]["boxes"],
            "adj_value": (counted["boxes"] - ledger[item]["boxes"]) * ledger[item]["unit_price"],
        })
    write("results/stock_gap.csv", rows)
