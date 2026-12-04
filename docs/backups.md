# Backups

How to back up and restore one account's notes or a whole Maple Notes instance.

Every user can download their own notes from **Settings → Backup & data** and restore them there, into the same
account or a new one on any Maple Notes server, 1.2 or later. For the whole instance, either let Maple Notes copy
itself to a folder every night ([Nightly backup to a folder](#nightly-backup-to-a-folder)), or back up the data
volume yourself ([Backing up by hand](#backing-up-by-hand)).

Whichever you use, keep the master key separately. A backup is useless without it, which is what keeps a leaked
backup safe. End-to-end encrypted content stays encrypted in backups too: after a restore it opens with the same
passwords and recovery keys as before.

Maple Notes also takes an automatic encrypted copy of the database before every database upgrade and keeps the newest
five in the data volume. The nightly backup never pushes those out.

## Nightly backup to a folder

Administrators can have a copy of the whole server written every night to a folder, usually a shared folder on a NAS
or another computer on your network. Docker mounts the share into the container; Maple Notes only writes files into
that folder (`MAPLE_BACKUP_DIR`). It has no network code of its own for this, and the share's address and password
stay in your Docker or Portainer settings.

### How it works

- **What each copy holds:** one `.tar` file per run, named `maple-backup-<tag>-YYYYMMDD-HHmmssZ.tar` (the time is
  UTC; the tag is 6 letters that tell this server's files apart from another server's in the same folder). Inside are
  a consistent, encrypted copy of the database (`maple.db`), the attachment files (`attachments/…`), the encrypted key
  ring (`keys/key-*.xml`) and `MANIFEST.json`, which lists every file with its size and SHA-256, the app version and
  the master key's fingerprint. Beside each archive is a `.sha256` file in the format `sha256sum -c` reads. **The
  master key is never in the archive.**
- **Safe while people write:** the database is copied with SQLite's online backup, and attachment files deleted during
  a run are kept until it ends, so every file the copy refers to is in the archive. A run and **Compact database**
  never overlap.
- **Written whole or not at all:** the archive is written as `….tar.partial` and renamed when complete; then it is read
  back from the folder and its SHA-256 compared (**Read back and check each copy**, on by default). A copy that does
  not match is deleted and the run counts as failed.
- **When:** daily at the time you choose, at first 03:00 in your own time zone (UTC when it is Automatic). The time zone
  is stored with the schedule. A run missed while the server was off happens once when it starts again (if the last
  good copy is more than 20 hours old).
- **How many are kept:** 7 daily, 4 weekly and 12 monthly copies, so at most about 23. After each good backup, older
  copies outside those are deleted, but only files this server wrote itself; anything else in the folder is never
  touched. If deleting is not allowed, the backup still counts as good, the status says so, and the old copies stay.
- **When it fails:** the card says why in plain words. After 2 failed runs in a row, or 36 hours without a good copy,
  every administrator sees a red banner on every page and gets a notification on devices where notifications are on,
  at most once a day, plus one when backups work again. Turning the backup on or off, changing its time, **Check
  folder**, **Back up now**, failures and deleted old copies are in the audit log.

### Setting it up

**1. Prepare the NAS.** Create a shared folder (for example `backups`, with a subfolder `maple-notes`) and a NAS
account that can only read and write that folder. Turn on snapshots or the recycle bin for it: someone who takes over
the Maple Notes server could delete what it wrote, and snapshots keep older copies out of its reach. Give the NAS a
fixed IP address in your router, and use that address below: names ending in `.local` do not resolve inside Docker.
SMB 3 must be on (it is by default on current NAS systems).

**2. Mount the share into the container.** The stacks have the lines ready, commented out. In the Portainer stack
([`deploy/portainer-stack.yml`](../deploy/portainer-stack.yml)), uncomment `MAPLE_BACKUP_DIR`, the
`maple-notes-backup:/app/backup-target` volume line, and the `maple-notes-backup` volume at the end, and put in your
NAS's IP address, share, folder and account:

```yaml
    environment:
      MAPLE_BACKUP_DIR: /app/backup-target
    volumes:
      - maple-notes-data:/app/data
      - maple-notes-key:/run/maple-key:ro
      - maple-notes-backup:/app/backup-target

volumes:
  maple-notes-backup:
    name: maple-notes-backup
    driver: local
    driver_opts:
      type: cifs
      device: "//192.168.1.20/backups/maple-notes"
      o: "username=maple-backup,password=${NAS_BACKUP_PASSWORD},vers=3.0,uid=1654,gid=1654,file_mode=0640,dir_mode=0750"
```

Then add `NAS_BACKUP_PASSWORD` with the NAS account's password under **Environment variables** below the stack
editor, and **Update the stack**. With `docker compose`, uncomment the same lines in `docker-compose.yml` (the volume
is called `maple-backup` there) and put `NAS_BACKUP_PASSWORD=…` in `.env`.

- `device` is `//<NAS IP>/<share>/<folder>`. With a name instead of an IP address, also add `addr=<name>` to `o`.
- `uid=1654,gid=1654` make the files belong to the user Maple Notes runs as (`USER 1654` in the image); without them
  it cannot write. `file_mode`/`dir_mode` keep the copies private to that user on the mount.
- `vers=3.0` asks for SMB 3 (use `vers=3.1.1` if your NAS offers it, or `vers=2.1` for an old one).
- Avoid commas in the password: they end the mount options. A `$` must be written `$$` in `docker-compose.yml`, but not
  in Portainer's environment variables or `.env`.
- Docker fixes a volume's options when it first creates it. To change the address or password later, stop the stack,
  remove the volume (`docker volume rm maple-notes-backup`; the files on the NAS stay), and deploy again.

**3. Turn it on.** In Maple Notes, open **Settings → Administration → Backup to a folder**. The card shows
`/app/backup-target` as **Connected** with the free space. Press **Check folder**: it writes a small test file, reads
it back and deletes it, and says in plain words what went wrong if it could not. Choose the time, press **Turn on
daily backups**, and then **Back up now** once to see a first copy arrive. While `MAPLE_BACKUP_DIR` is not set, the
card says **Not set up**.

### If the NAS is off when the container starts

Docker mounts the share when the container starts. If the NAS cannot be reached then, Docker cannot start the
container, so **Maple Notes does not start until the NAS is back** (then start the stack again). If the NAS goes away
while Maple Notes runs, the app keeps working and only that night's backup fails, with a **Backup folder not
connected** message.

Because the container's own disk is read-only, a share that is not mounted can never fill the server's disk instead:
the folder is simply missing, and Maple Notes reports it.

**Alternative: mount the share on the host.** If Maple Notes must start even while the NAS is off, mount the share on
the Docker host instead, with `nofail` so the host boots without it, and give the container the mounted folder as a
bind mount. In `/etc/fstab` on the host (the password in a file only root can read):

```text
//192.168.1.20/backups/maple-notes  /mnt/maple-backup  cifs  credentials=/root/.maple-nas,vers=3.0,uid=1654,gid=1654,file_mode=0640,dir_mode=0750,nofail,_netdev  0  0
```

with `/root/.maple-nas` holding `username=maple-backup` and `password=…` on two lines (`chmod 600`). Then use
`- /mnt/maple-backup:/app/backup-target` as the container's volume line instead of the named volume. While the share
is not mounted, the folder is the host's empty mount point; to keep copies from landing on the host's own disk then,
make that empty folder unwritable for the container (`sudo chown root:root /mnt/maple-backup && sudo chmod 755
/mnt/maple-backup` before mounting), so a run fails with a plain message instead.

### Restoring from a nightly copy

Restoring is done by hand. You need the archive, Docker on the server, and the same master key the server had.

1. **Check the copy.** In the backup folder (on the NAS, or a copy of the two files on your computer):

   ```sh
   sha256sum -c maple-backup-a1b2c3-20261204-213000Z.tar.sha256
   ```

   It must say `OK`.

2. **Unpack it and check every file against the manifest:**

   ```sh
   mkdir restore
   tar xf maple-backup-a1b2c3-20261204-213000Z.tar -C restore
   cd restore
   jq -r '.files[] | "\(.sha256)  \(.path)"' MANIFEST.json | sha256sum -c --quiet - && echo "All files match"
   jq -r '.appVersion, .keyFingerprint' MANIFEST.json
   cd ..
   ```

   The key fingerprint must match the one the server prints at startup (`Master key fingerprint: …` in the
   container's log). Restore into a Maple Notes of the same version or newer.

3. **Put it into the data volume.** Stop Maple Notes, keep the current files aside, and copy the restored ones in
   (the volume is `maple-notes-data` with the Portainer stack, `<project>_maple-data` with `docker compose`):

   ```sh
   docker stop maple-notes
   docker run --rm -v maple-notes-data:/data -v "$PWD/restore":/restore:ro alpine sh -c '
     set -e
     mkdir -p /data/before-restore
     for f in maple.db maple.db-wal maple.db-shm attachments keys; do
       if [ -e "/data/$f" ]; then mv "/data/$f" /data/before-restore/; fi
     done
     cp /restore/maple.db /data/maple.db
     mkdir -p /data/attachments /data/keys
     if [ -d /restore/attachments ]; then cp -a /restore/attachments/. /data/attachments/; fi
     cp -a /restore/keys/. /data/keys/
     chown -R 1654:1654 /data/maple.db /data/attachments /data/keys'
   docker start maple-notes
   ```

   The old `maple.db-wal` and `maple.db-shm` files are moved away on purpose: they belong to the replaced database and
   must not be applied to the restored one.

4. **Start with the same master key** and sign in. Once everything looks right, delete `before-restore` from the
   volume.

Notes and files created after the copy was made are not in it. Files that were uploaded during the run but are not
referenced by the restored database are removed by the hourly cleanup.

## Backing up by hand

Everything lives in the data volume. A consistent backup while Maple Notes keeps running:

```sh
# 1. Write an encrypted copy of the database to /app/data/backups
docker exec maple-notes dotnet /app/MapleNotes.Server.dll backup

# 2. Archive the backups, attachments and key ring
docker run --rm -v maple-data:/data -v "$PWD":/out alpine \
  tar czf /out/maple-backup-$(date +%F).tgz -C /data backups attachments keys
```

**To restore:**
1. Stop the container.
2. Put `attachments/` and `keys/` back into the volume, and copy the chosen database backup to `maple.db`.
3. Delete any `maple.db-wal` and `maple.db-shm` files in the volume. They belong to the replaced database and must
   not be applied to the restored one.
4. Start the container with the **same** master key.

---

[← Back to the README](../README.md#documentation)
