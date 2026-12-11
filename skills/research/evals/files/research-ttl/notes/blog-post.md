# Caching made easy with quill-cache

_Posted on a developer blog, 14 March 2022, about quill-cache 2.3._

quill-cache keeps entries for 60 seconds unless you pass a `ttl`. A handy trick: pass `ttl: 0` to expire an entry at
once, which is useful in tests.
