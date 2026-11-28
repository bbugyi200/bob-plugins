# Task-cancel vectors

`vectors.json` was copied byte-for-byte from bob-cli at commit
`400a2402` (`feat(cancel)!: stamp Cancel Log entries at the write minute`),
from `tests/fixtures/task_cancel/vectors.json`. bob-cli is the source of truth;
the Obsidian mirror consumes every `cancel`, `prune`, `rule`, `key`, and
`config` case that is not marked `rust_only`.
