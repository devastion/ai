import csv
import math
import sys
from statistics import median


def compare():
    rows = csv.reader(sys.stdin, strict=True)
    if next(rows, None) != ["baseline", "candidate"]:
        sys.exit("Expected CSV header: baseline,candidate")

    baseline, candidate = [], []
    for row in rows:
        try:
            before, after = map(float, row)
        except ValueError:
            sys.exit(f"Line {rows.line_num}: expected two numbers")
        if not all(math.isfinite(x) and x >= 0 for x in (before, after)):
            sys.exit(f"Line {rows.line_num}: expected finite nonnegative samples")
        baseline.append(before)
        candidate.append(after)

    if not baseline:
        sys.exit("Expected at least one pair of samples")

    print(f"Pairs: {len(baseline)}")
    for name, samples in (("Baseline", baseline), ("Candidate", candidate)):
        print(f"{name}: median {median(samples):g}, range {min(samples):g} to {max(samples):g}")
    reference = median(baseline)
    if reference == 0:
        print("Median change: undefined (zero baseline)")
    else:
        print(f"Median change: {(median(candidate) - reference) / reference:+.2%}")


if __name__ == "__main__":
    try:
        compare()
    except csv.Error as error:
        sys.exit(f"Invalid CSV: {error}")
