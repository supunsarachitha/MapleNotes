# Backups

How to back up and restore one account's notes or a whole Maple Notes instance.

Every user can download their own notes from **Settings → Backup & data** and restore them there, into the same
account or a new one on any Maple Notes server, 1.2 or later. For the whole instance, back up the data volume.

Everything lives in the data volume. A consistent backup while Maple Notes keeps running:

```sh
# 1. Write an encrypted copy of the database to /app/data/backups
docker exec maple-notes dotnet /app/MapleNotes.Server.dll backup

# 2. Archive the backups, attachments and key ring
docker run --rm -v maple-data:/data -v "$PWD":/out alpine \
  tar czf /out/maple-backup-$(date +%F).tgz -C /data backups attachments keys
```

Keep the master key separately. A backup is useless without it, which is what keeps a leaked backup safe.
End-to-end encrypted content stays encrypted in backups too: after a restore it opens with the same passwords and
recovery keys as before.

**To restore:**
1. Stop the container.
2. Put `attachments/` and `keys/` back into the volume, and copy the chosen database backup to `maple.db`.
3. Delete any `maple.db-wal` and `maple.db-shm` files in the volume. They belong to the replaced database and must
   not be applied to the restored one.
4. Start the container with the **same** master key.

Maple Notes also takes an automatic encrypted backup before every database upgrade and keeps the newest five.

---

[← Back to the README](../README.md#documentation)
