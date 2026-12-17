import json
import sys

cases = json.load(sys.stdin)
if not isinstance(cases, list) or not cases:
    sys.exit('Expected a nonempty trigger array')
seen = set()
positive = 0
for index, case in enumerate(cases):
    if not isinstance(case, dict) or not isinstance(case.get('should_trigger'), bool):
        sys.exit(f'Invalid label at index {index}')
    query = case.get('query')
    if not isinstance(query, str) or not query.strip() or query.strip() in seen:
        sys.exit(f'Blank or duplicate query at index {index}')
    seen.add(query.strip())
    positive += case['should_trigger']
negative = len(cases) - positive
print(f'Positive: {positive}; negative: {negative}')
if min(positive, negative) < 2:
    sys.exit('Need two examples per label for a holdout')
