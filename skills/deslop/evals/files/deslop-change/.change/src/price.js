export const applyTax = (amount, rate) => amount * (1 + rate);

// Helper that rounds a value to two decimal places.
const roundToCents = (value) => {
  // Multiply by 100, round it, then divide by 100 again.
  return Math.round(value * 100) / 100;
};

export const applyTaxRounded = (amount, rate, options = {}) => {
  // If the caller asked to skip rounding, return the raw amount.
  if (options.skipRounding) {
    return applyTax(amount, rate);
  }
  // Otherwise round the taxed amount to cents.
  return roundToCents(applyTax(amount, rate));
};
