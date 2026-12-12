# Pinned development contracts

These distributed npm archives contain versioned SDK/runtime/testkit contracts,
compiled ESM/declarations, public documentation, licenses and notices. Their
filenames include an immutable content hash; contracts.json records full SHA-256
and versions. The root lockfile pins npm integrity and exact versions. Sources
depend on SDK 1.0.0, never the application workspace or production runner.

A maintainer may publish these packages to a chosen npm-compatible registry and
replace file specifications with the same exact published versions. Regenerate
the lockfile deliberately when changing a contract pin; do not overwrite a
published archive or introduce an application source dependency.
