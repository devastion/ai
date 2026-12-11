# Changelog

## 2.0.0

Breaking changes:

- `formatDate(date)` is removed. Use `format(date, 'YYYY-MM-DD')`.
- `parse(text)` throws a `RangeError` for text it cannot parse instead of returning `null`.
- The `utc` option of `parse` is removed; dates are always local.
- Node.js 20 or later is required.

## 1.2.0

- Add the `utc` option to `parse`.

## 1.1.0

- Add `formatDate(date)`.
