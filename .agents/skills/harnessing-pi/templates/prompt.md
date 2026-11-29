---
description: __DESCRIPTION__
argument-hint: "<required> [optional]"
---
<!--
Copy this file to <prompts dir>/__NAME__.md; the file name becomes /__NAME__.
Placeholders: $1, $2 … one argument; $@ or $ARGUMENTS all of them; ${1:-default} with a default; ${@:N} from position N.
Wrap user-supplied content in tags so it is read as data, not instructions.
Delete this comment.
-->
__INSTRUCTION__

<task>
$1
</task>

<focus>
${2:-correctness, security, and error handling}
</focus>

Output:
- __OUTPUT_SHAPE__
