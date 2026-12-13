# Controlled production migration package

These files are preparation artifacts only. They have not been executed against production and must not be run until the operator compares the production findings with the complete migration history and obtains explicit approval.

The package assumes the historical assisted-booking base migrations (`20261202000100`–`20261202000500`) are already represented by the existing production V2 RPC. If that assumption is false, stop and apply those base migrations first using the same controlled process.

The batches use `psql` `\ir` includes, `ON_ERROR_STOP`, and explicit dependency checks. Each included migration owns its own transaction behavior; do not wrap the whole package in one transaction. Take the fresh logical backup before Batch 1.
