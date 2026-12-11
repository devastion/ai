export function quantity(value) {
  return value || 1;
}

// The title is used in the emailed invoice header.
export function title() {
  return 'Invoice';
}

// This label is displayed beside the invoice total.
export function currency() {
  return 'USD';
}
