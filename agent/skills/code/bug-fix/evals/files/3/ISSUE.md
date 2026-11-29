# Issue 42: export crashes on empty list

Running `python export.py` with an empty rows list crashes with:

    ZeroDivisionError: division by zero

Seen once in CI. Not sure which inputs trigger it. Config file `settings.ini` is also read but may be unrelated.
