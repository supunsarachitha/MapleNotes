// The user guide shown on the Help page. Written for people using Maple Notes, not running it; each section is
// Markdown (tag examples go in `code`, since plain #words become tag links).

export interface GuideSection {
  id: string;
  title: string;
  body: string;
}

export const GUIDE: GuideSection[] = [
  {
    id: "writing",
    title: "Writing notes",
    body: `Tap the round **+** button at the bottom right of **Home** (or press N) to open the editor full screen, write, and
choose **Post** (or press Ctrl+Enter, ⌘+Enter on a Mac). Closing the editor with **×** or Esc keeps what you wrote; a dot
on the + button shows a draft is waiting. Your newest notes are at the top.

- **Formatting.** Use the toolbar above the text box for bold, italic, strikethrough, headings (three sizes), bulleted
  and numbered lists, checklists, quotes, code, links, a divider line and a table, or type
  [Markdown](https://commonmark.org/help/) yourself. Ctrl/⌘+B, I and K are shortcuts for bold, italic and links. The
  first two buttons undo and redo changes. On a phone the toolbar takes two lines.
- **Pictures and files.** Choose the paperclip, paste, or drag files onto the box. They upload while you write.
- **Full screen.** Turn on **Open the editor in full screen** in [Settings → Writing](/settings/writing), under Editing. Then editing a note, or clicking into the Today box, opens a full screen view too. Esc closes it.
- **Checklists.** Tick a checklist's boxes right in the note; the change is saved straight away.
- **Changing a note.** Open a note's **⋯** menu to edit it, pin it to the top, label it, copy its text, archive it or
  delete it. Editing starts with the cursor at the end of the note, ready to carry on. Archived notes wait in the
  **Archive**, where you can restore them, and deleted ones in the [trash](/trash). To edit a note faster, turn on
  **Double-tap to edit** in [Settings → Writing](/settings/writing), then double-tap the note (or double-click it).
- **Adding the time.** Turn on **Add the time when a note opens** in [Settings → Writing](/settings/writing), under
  Editing, to keep a log with times. On Home, a new note from the + button then starts with the current time (such as
  7:00 PM) and the cursor on the line below; a note you edit there gets a blank line and the time at its end. The time
  uses your device's language and the time zone chosen in Settings. If you close the note without writing anything,
  the time is left out, so just opening a note does not change it. Quick notes and Today's note are not stamped.
- **Printing a note.** Choose **Print…** in its **⋯** menu. Only that note is printed, black on white, with its pictures
  and the names of its other files. To keep it as a PDF, choose **Save as PDF** in the print dialog.
- **Leaving before saving.** If you go back, or to another page, while a new note or an edit is not saved yet, Maple
  Notes asks whether to **Save** it, **Discard** it, or **Keep editing**. Closing or reloading the tab gets your
  browser's own "Leave site?" question.`,
  },
  {
    id: "titles",
    title: "Titles and dates",
    body: `Turn on **Note titles** in [Settings → Writing](/settings/writing) to get a title field above your text. The title is saved as the
note's first line, as a heading, so it also shows up in searches and exports.

With **Start titles with today's date**, new notes begin with the date. Choose how dates look under **Date format**.
The date on its own is not enough to post, so an untouched box never becomes an empty note.

Quick notes have no title field unless you also turn on **Titles on quick notes**.`,
  },
  {
    id: "tags",
    title: "Tags",
    body: `Add tags anywhere in a note by typing a word after a hash, like \`#ideas\` or \`#groceries\`. Use a slash for
nested tags, like \`#work/meetings\`.

Choose a tag in a note, or open **Tags** in the menu, to see its notes. Choosing a parent tag such as \`#work\` also shows
notes tagged \`#work/meetings\`. The Tags page lists every tag with how many notes use it, and has a filter for when
there are many.

To keep your tags consistent, turn on **Suggest tags while typing** in [Settings → Writing](/settings/writing). When you
type a hash, the tags you already use appear under it, the most used first; pick one with the arrow keys and Enter (or
Tab), or tap it. Esc closes the list.`,
  },
  {
    id: "labels",
    title: "Labels",
    body: `Labels are coloured markers you put on notes and todo lists by hand, such as *Work* in blue or *Urgent* in red.
Unlike tags, they are not part of what you write, so adding or removing one never changes a note.

Turn on **Use labels** in [Settings → Labels](/settings/labels), where you also create, rename, recolour and delete them.
Then choose **Labels…** in a note's **⋯** menu to tick the ones it should have; you can create a new label right there
by typing its name. A note shows its labels at the bottom, and choosing one, or a label in the side menu, lists its
notes.

To label new notes for you, tap labels under **Add labels to new notes** in [Settings → Labels](/settings/labels).
Every note you write with the **+** button on Home then starts with them, shown as chips under the text; tap a chip to
take that label off the note before you post it. The choice is saved with your account, so it works on all your
devices. Quick notes, todo lists and today's note do not get them.

To keep some notes out of the way, choose the eye next to a label in [Settings → Labels](/settings/labels): notes and
quick notes with that label no longer show on Home or in Quick notes, only on the label's page and in searches. Todo
lists stay in their tab. Take the label off a note, or turn the eye off, and the note is back where it was. While
labels are turned off, nothing is hidden.

With end-to-end encryption, label names are encrypted like your notes. Their colours, and which notes carry them, are
not. Exports list each note's labels by name, and restoring one brings them back.`,
  },
  {
    id: "search",
    title: "Searching",
    body: `Type in **Search notes** at the top of the menu and press Enter. Search looks through the text of your notes and the
names of attached files. Archived notes are not included.`,
  },
  {
    id: "todo",
    title: "Todo lists",
    body: `Open **Todo** in the menu and create a list, such as "Groceries". Add items in the box at the bottom of the list,
tick them off as you go, and choose an item to change its text. A ticked item moves to the bottom of the list, and
new items go above the ticked ones; untick an item to put it back at the end of the open items. The list's **⋯** menu can rename it, clear the
ticked items, pin it, archive it or delete it.

To put an item in another place, drag it by the dotted handle on its left. With a keyboard, move to the handle with
Tab and press the up or down arrow; Home and End move it to the top or the bottom.

To change many items at once, choose **Edit as Markdown** in the list's **⋯** menu. Each item is a line: \`- [ ]\` for
one to do and \`- [x]\` for one done. Reorder, add or delete lines, or paste a list; lines without a box become items
to do. Choose **Save**, or press Ctrl+Enter (⌘+Enter on a Mac).

Todo lists stay out of your Home timeline, but searches and tags find them.`,
  },
  {
    id: "quick",
    title: "Quick notes",
    body: `**Quick notes** is a scratchpad for things you jot down in passing, kept out of your timeline. Tap the round **+**
button at the bottom right (or press N) to write one, as on Home; closing the editor keeps the draft. When a quick note
turns out to be worth keeping, open its **⋯** menu and choose **Move to Home**. A timeline note can also move to quick
notes.`,
  },
  {
    id: "daily",
    title: "Daily notes",
    body: `Turn on **Daily notes** in [Settings → Writing](/settings/writing) to get a **Today** card at the top of Home, titled with today's
date. Write in it and it becomes today's note; days you skip leave no empty notes. If you start the day's note on two
devices at once, the second one adds to it rather than starting another.

**A template** gives each new day's note the same start, such as headings or a checklist. Write it as an ordinary note,
then choose **Use as daily-note template** from its **⋯** menu. Today's card then starts with its text, ready to fill in;
the template's title, if it has one, is left out, and its files are not copied. Edit the note to change the template.
A quick note or an archived note works well for it, as it stays out of your timeline. To stop, choose **Stop using as
daily template** from its menu, or **Stop using** under Daily notes in [Settings → Writing](/settings/writing).`,
  },
  {
    id: "calendar",
    title: "The calendar",
    body: `The calendar in the menu marks the days you wrote on. Choose a day to see that day's notes, and use the arrows to go
to other months. You can turn the calendar off in [Settings → Side menu](/settings/menu).`,
  },
  {
    id: "reminders",
    title: "Reminders",
    body: `To be reminded of a note, choose **Remind me…** in its **⋯** menu: later today, tomorrow morning, next Monday, or
a date and time of your own, once or every day, week or month. A bell on the note shows when; tap it to change or
remove the reminder. **Reminders** in the menu lists what is coming up.

Reminders arrive as notifications, even when Maple Notes is closed, on each device where you turn them on in
[Settings → Notifications](/settings/notifications) (with **Send a test** to check). On iPhone and iPad they work once
Maple Notes is on the Home Screen (iOS 16.4 or later): tap **Share**, then **Add to Home Screen**, and turn them on from
there. Times follow your time zone in [Settings → Appearance](/settings/appearance), and a repeating reminder keeps its
time when the clocks change.

The notification shows the note's first line, so it may appear on a locked screen; with end-to-end encryption the
server cannot read your notes, and the notification only says to open Maple Notes. Reminders on archived notes or notes
in the trash are not sent.`,
  },
  {
    id: "budgets",
    title: "Budgets",
    body: `Turn on **Budgets** with its eye in [Settings → Side menu](/settings/menu) to get it in the menu. A project is anything
with a budget: a renovation, a trip, a wedding, or a month of groceries. Tap **New project**, give it a name, a budget
and dates, then list the big costs you already know about. With **Use these as categories** on (it is by default),
each cost you list also becomes a category with its amount as its share of the budget.

A project leads with its **forecast final cost**. While costs are listed as expected, the forecast is your plan: what
you have spent plus what is still expected, plus an **allowance for surprises**, a percentage of what is still expected
(tap **Change** to pick another, or turn it off). With nothing expected, the forecast carries your spending pace on to
the end date. **Based on your plan** explains which one is used. Under the chart, the project says when the money runs
out and what to trim to finish on budget.

Use **Spent** at the bottom when you pay for something, and **Expect** for a cost still to come. When an expected cost
is paid, tap **Paid** on it and enter what it really cost, so it is not counted twice; its details and photo carry over.
When you pay it bit by bit, tap **Pay part** on it instead (also in its sheet) and enter what you paid this time. The
cost then shows how much is paid and how much is left, the forecast counts only what is left, and the payment shows
under Spent as "towards" that cost. Paying more than expected is fine: the cost shows how much over it went. **Paid** on
a partly paid cost fills in what is left and closes it; **Done** in its sheet closes it without paying the rest, so
what was left drops out of the forecast. Deleting a payment puts it back into what is left, and deleting the expected
cost keeps its payments as spent.
Every cost can keep details and a receipt or quote photo; tap it to see them, edit it or delete it. A project's **⋯**
menu renames it, changes its budget and dates, archives it or moves it to the trash.

The **Categories** tab shows the forecast for each category. Shares are optional: tap **Edit shares** to give each
category its part of the budget, add categories, rename them or remove them. A new name is used on that category's
costs too; removing a category only drops its share, and its costs keep it. **Split evenly** shares the budget out for
you, and the sheet tells you what is not assigned yet or how much too much you have assigned. With shares set, each
category shows how much it is over or has to spare, and the advice names the category that runs over its share most.

All your budgets use one currency, chosen in [Settings → Budgets](/settings/budgets), which also sets the allowance new
projects start with. Changing the currency changes the symbol only: nothing is converted. Budgets stay out of your
timeline, searches and tags, but your exports and backups include them.`,
  },
  {
    id: "habits",
    title: "Habits",
    body: `Turn on **Habits** with its eye in [Settings → Side menu](/settings/menu) to get it in the menu. Add a habit, such as "Read 20
minutes", then tap a day's circle on each day you do it; tap it again to undo. The last seven days are shown, with
today outlined, and the arrows go back a week at a time, so you can fill in a day you missed.

Under your habits, **Progress** shows how many of the possible days you did each week or month, for all your habits
or just one, with your current and best streak. A habit counts from the day you added it.

**Calendar** shows a whole month: for one habit, the days you did it; for all of them, the days you did all or some.
Use the arrows to look at earlier months. To tick a day, use the list above.

A habit's **⋯** menu renames, archives or deletes it. Archived habits keep their history under **Archived habits**
until you restore them. Habits stay out of your timeline, searches and tags, but your exports and backups include
them.`,
  },
  {
    id: "pictures",
    title: "Pictures, video and files",
    body: `Choose a picture to open it full screen. Move between a note's pictures with the arrows, the arrow keys or a swipe,
download it with the download button, and close with Esc or ✕. To zoom in, pinch the picture or double-tap the part you
want to see (double-tap again to go back), and drag to look around while zoomed in; swiping to the next picture works
at normal size. Videos and audio play in the note, and other files
download when you choose them.

Pictures, players and link previews load as you scroll towards them, so a long timeline opens quickly however many
files it has.

To save space, turn on **Shrink photos before uploading** in [Settings → Notes & files](/settings/notes): large photos are
resized and saved as WebP before they upload (as JPEG in browsers that cannot save WebP, today Safari and every browser
on iPhone and iPad), and their location and camera details are left out. Pictures with see-through parts, such as
screenshots of logos, are shrunk too where WebP is used; animated pictures are uploaded as they are. Then choose a
**Photo size**: **Large** (2560 pixels on the longest side) stays sharp on big screens and is often a tenth of the
original; **Medium** (1920 pixels) and **Small** (1280 pixels) are smaller still, and saved at a lower quality, which
suits photos you mostly look at on a phone. The full-size original is not kept, and photos you uploaded earlier stay as
they are.`,
  },
  {
    id: "moods",
    title: "Moods and stickers",
    body: `Turn on **Mood tracker** in [Settings → Writing](/settings/writing) to give notes and quick notes a mood: Awful,
Bad, Okay, Good or Great. Pick one in the composer's mood button, shown as a smiley on the note card after the time.
Todo lists and habits cannot have a mood.

**Stickers** add pictures from sticker packs to your notes. Turn on **Stickers** in [Settings → Writing](/settings/writing),
then add a pack from a ZIP file. Stickers are kept in this browser and synced to your other devices as picture attachments,
so they stay on a note even if you remove the pack. A sticker shows above the note's gallery, not in it, and comes
through in exports and backups, where it is compatible with Falcon Notes. With end-to-end encryption, a mood is
encrypted with the note and a sticker's flag is encrypted with the file; the server never learns which notes have them.`,
  },
  {
    id: "links",
    title: "Link previews",
    body: `With **Link previews** on in [Settings → Notes & files](/settings/notes), notes show the title and description of the pages they link
to. To get them, the server visits each linked page, so it learns which links you save, even if your notes are
end-to-end encrypted. That is why they are off until you turn them on, and why Maple Notes asks you to confirm when you
do. Your server's administrator may also have switched them off for everyone.`,
  },
  {
    id: "appearance",
    title: "Appearance",
    body: `Under [Settings → Appearance](/settings/appearance), choose **Light**, **Dark**, or **Device** to follow your phone
or computer, pick an accent colour, choose the day your weeks start on in the calendars, and make your notes' text or
the side menu's text smaller or larger.

**Time zone** decides which day a note was written on, the times shown on notes, when today's daily note starts, and
which day a habit is ticked for. **Automatic** uses each device's own time zone. Choose one, such as your home's, to
see the same days and times on every device, even while you travel.

Under [Settings → Side menu](/settings/menu), put the menu's items in the order you use them: drag an item by its
handle, or move it with its arrows. Its eye hides or shows it. Your choices follow you to every device you sign in on.`,
  },
  {
    id: "install",
    title: "Installing the app",
    body: `Maple Notes can live on your home screen and open in its own window, like any other app:

- **iPhone and iPad (Safari):** tap the **Share** button, then **Add to Home Screen**.
- **Android (Chrome):** open the **⋮** menu and choose **Add to Home screen** or **Install app**.
- **Computer (Chrome, Edge):** choose the install icon at the right of the address bar.

The installed app keeps its own sign-in: sign in once inside it (and, with end-to-end encryption, unlock your notes
there too). It opens without a connection too, as the next section explains.`,
  },
  {
    id: "offline",
    title: "Reading and writing offline",
    body: `If you signed in with **Keep me signed in**, Maple Notes keeps your notes on this device, so it opens and shows
them when your phone or computer is offline, or your server cannot be reached. A note at the top says when you are
reading saved copies, which happens whenever the server cannot be reached, even if your device has a connection.

- **Every note is kept.** While the app is open and online, it downloads all your notes, todo lists, quick notes,
  habits and budgets in the background and keeps them up to date, so offline you can open any of them, browse every
  list, tag, label and day, and **search** them all, even notes you never opened on this device. The archive, the
  trash, pictures and other files are not kept; they need a connection.
- **It opens at once.** With every note kept, the app does not wait for your server when it starts or when you open a
  list: it shows the notes on this device straight away and quietly updates them when the server's answer arrives
  (usually within a second). This is not being offline, so the note at the top does not show for it.
- Turn this off, or see when the copy was last updated, how many notes it holds and how much space it takes, in
  **Settings → Notes & files → Offline** (**Update now** brings it up to date at once). The switch is for this device
  only. Turning it off deletes the copy; notes then need a connection to open.
- **Saving is instant.** Every change you make (new notes, todo lists, quick notes and daily notes, edits, ticked
  items, habit marks, budgets) is kept on this device at once and sent to your server in the background, in the order
  you made it, so saving never waits for the network, online or offline. Until the server has a change, the note shows
  **Not saved yet**; online that usually lasts less than a second. Offline, changes wait and are saved by themselves
  once the server can be reached again, while the app is open. Each one is saved once, even if the server got it before
  the connection dropped.
- Pinning, unpinning, archiving, moving to the trash and restoring work offline too: the note moves at once (a pinned
  note to the top, an archived or trashed one off Home) and the change is saved later, in the order you made it. If the
  note was also pinned, archived or trashed on another device meanwhile, your most recent change wins. Restoring from
  the archive or the trash offline works only while that list is still open from before, since those lists are not
  kept on the device.
- Labels, opening the archive or the trash, emptying the trash, deleting for good and adding files still need a
  connection.
- If a note you edited offline was also changed on another device in the meantime, nothing is overwritten: your
  version is saved as a separate note, next to the other one, and the app tells you. Edits made while online work as
  they always did: the last one saved wins.
- With end-to-end encryption, the saved copies stay encrypted. When the app opens offline, enter your password to unlock
  them; it is checked on this device. Searching opens them in memory only.
- A device that stays away from the server longer than the sign-in lasts (30 days after you last used the app, unless
  an administrator chose up to 400 in Settings → Administration) must sign in again when it is back. The saved copies
  are deleted then; changes not saved yet are kept and saved after you sign in. Another account signing in, or a
  change of encryption, deletes them too.
- Signing out deletes the saved copies, and any changes not saved yet (the app asks first). A session without **Keep me
  signed in** keeps nothing on the device and saves straight to the server, so use that on a shared computer.
- The app waits a few seconds for your server, then opens the saved copies. That also covers a phone whose network
  neither works nor fails (a VPN or private DNS app that stays on in airplane mode, or Wi-Fi without internet), and a
  server whose proxy answers with an error page or its own sign-in page. If nothing is saved and the server does not
  answer, the app says it cannot reach its server, with **Try again**.
- If your server is behind a sign-in page (such as Cloudflare Access) and the app shows saved copies although your
  device is online, that sign-in may have expired: tap **Sign in again** in the note at the top to open the app from
  the server and sign in there.`,
  },
  {
    id: "features",
    title: "Choosing your features",
    body: `Everything beyond plain notes can be switched on or off. In [Settings → Side menu](/settings/menu), the eye next to Todo, Quick notes,
Habits, Tags, Archive and Help shows or hides that page (Home always shows), and the calendar has its own switch.
Daily notes, moods and stickers are in [Settings → Writing](/settings/writing), labels in [Settings → Labels](/settings/labels), and the trash,
photo shrinking and link previews in [Settings → Notes & files](/settings/notes). Turning something off only hides it; nothing is deleted, and it all
comes back when you turn it on again. With Help hidden from the menu, this guide is still at [/help](/help).
Settings itself is the gear at the top right, next to today's date.

To find a setting quickly, type in **Search settings** at the top of the Settings list, for example *dark*, *2FA*,
*export* or *currency*. Choose a result to open its section: the page scrolls to the setting and highlights it. Esc or
the × clears the search.`,
  },
  {
    id: "trash",
    title: "The trash",
    body: `Deleting a note, todo list or habit moves it to the trash, and **Undo** in the message that appears brings it
straight back. The trash is not in the menu: open it from [Settings → Backup & data](/settings/data). There you can
**Restore** anything to where it was, **Delete forever** one item, or **Empty trash**.

Things stay in the trash for 30 days, then they are deleted for good by themselves. To keep them for 7, 14, 90 days or
a year, or until you empty the trash yourself, choose **Keep deleted notes** in [Settings → Notes & files](/settings/notes).
A shorter time also applies to what is already there. Until then they still count towards your storage, and they are
left out of your timeline, searches, tags, the calendar and exports.

If you would rather delete for good at once, turn the **Trash** off in [Settings → Notes & files](/settings/notes);
deleting then asks first.`,
  },
  {
    id: "encryption",
    title: "Keeping your notes private",
    body: `Your server always keeps its database encrypted. Under **Encryption** in [Settings → Privacy &
security](/settings/security) you choose how much more protection your own notes get:

- **Encrypted at rest** (the usual choice): your notes and files are also encrypted with a key of your own, which the
  server holds. This protects against stolen disks and leaked backups.
- **End-to-end**: your browser encrypts notes, tags, label names, file names and files with a key only you hold.
  Nobody else can read them, not even whoever runs the server.
- **Off**: only the database encryption. Your files are still encrypted on disk, with a key of the server's.

When you turn on end-to-end encryption you get a **recovery key**. Save it somewhere safe, such as a password
manager or on paper. It is the only way back in if you forget your password; without the password or the recovery
key, nobody can recover your notes. On a new device, you unlock your notes by entering your password.

End-to-end encryption keeps your notes safe from the server, but your browser still loads the app from it. **Verify
this app** in [Settings → About](/settings/about) compares the files your browser loaded with the list published for
this version. It finds files changed on the way, but a server that was taken over could fake it too. Whoever runs the
server, or anyone you trust, can run the stronger check from the documentation, "Checking the web app" in
docs/security.md, which compares the server's files with the signed list of the release on GitHub.`,
  },
  {
    id: "account",
    title: "Your name",
    body: `[Settings → Account](/settings/account) shows your username and the name the app shows for you. Choose
**Change** to pick another display name; leave it empty to use your username.`,
  },
  {
    id: "password",
    title: "Passwords and signing out",
    body: `Change your password in [Settings → Privacy & security](/settings/security). This signs you out on your other
devices.

- **Forgot your password?** With end-to-end encryption, choose **Forgot your password?** on the sign-in page and enter
  your recovery key. Without end-to-end encryption, a forgotten password cannot be reset, so keep it in a password
  manager.
- **Signed-in devices.** The same page lists every browser and device signed in to your account, with **This device**
  marking the one you are using, and when each signed in and was last used. **Sign out** next to one ends that session
  only: a copy of its cookie stops working too. Every session ends 90 days after its sign-in, however often it is used.
- **Lost a device?** Sign it out from the list, or use **Sign out everywhere** to end every session at once.
- **New sign-ins.** When your account signs in from a browser or network it has not used in the last 90 days, your
  other devices show a banner: "New sign-in on <device>, <time>. Not you? Sign out everywhere." Devices with
  notifications on also get a notification (it never contains your notes). Choose **It was me** to dismiss it on every
  device, or **Sign out everywhere** if it was not you, then sign in again and change your password. The list above
  marks such a session **New device**. The very first sign-in of an account raises no notice.
- **Confirm it is you.** Exporting your notes, an administrator's changes, adding or removing a passkey, turning off
  two-factor sign-in and new recovery codes ask you to confirm it is you, unless you signed in or confirmed in the last
  10 minutes on this device: enter your password, a code from your authenticator app, or use a passkey, and the change
  goes ahead. Dialogs that already ask for your password use it for this too. A session left open on another
  computer is then not enough to take your notes or weaken your account.
- **Locked out for a while?** Five wrong passwords in a row lock the account for 15 minutes. This counts wrong
  passwords and codes typed to confirm a change in Settings too, not only at sign-in.`,
  },
  {
    id: "two-factor",
    title: "Two-factor sign-in",
    body: `Two-factor sign-in is optional, unless your server requires it (below). With it on, signing in needs a code from an authenticator app on your phone as well
as your password, so a stolen password alone is not enough.

1. In [Settings → Privacy & security](/settings/security), choose **Turn on two-factor sign-in**.
2. Scan the QR code with an authenticator app, such as Aegis, 2FAS, Google Authenticator or a password manager. On the
   phone itself, choose **Open in authenticator app**, or type the key shown.
3. Enter the 6-digit code the app shows, and your password.
4. Save the ten **recovery codes**. Each one signs you in once if you lose your phone. You see them only once.

Turning it on signs you out on your other devices. From then on, after your password the app asks for the code; type
a recovery code there if your phone is not at hand. A password reset with the recovery key asks for it too.

In the same place you can create new recovery codes, which makes the old ones stop working, or turn two-factor sign-in
off; both need your password and a code. If you lose both your phone and your recovery codes, an administrator can
turn it off for you.

**When the server requires it.** Administrators can require two-factor sign-in or a passkey for administrators or for
everyone. If your account has neither, signing in shows **Add a second sign-in step** instead of your notes: turn on
two-factor sign-in or add a passkey there, and the app opens. One of the two is enough. Until then you can only set one
up or sign out; your notes stay as they are. While the server requires it, an administrator cannot turn off your
two-factor sign-in unless you also have a passkey.`,
  },
  {
    id: "passkeys",
    title: "Passkeys",
    body: `A passkey signs you in with your fingerprint, face or device PIN instead of your password. Your phone, computer or
password manager keeps it, and it works only on this site, so it cannot be guessed or phished.

1. In [Settings → Privacy & security](/settings/security), choose **Add a passkey**.
2. Give it a name if you like, such as "Phone", and enter your password.
3. Confirm with your fingerprint, face or PIN when your device asks.

On the sign-in page, choose **Sign in with a passkey**; some browsers also offer your passkeys when you tap the
username. A passkey sign-in does not ask for a two-factor code.

With end-to-end encryption, a passkey can also unlock your notes, so you need no password at all. Most current phones,
computers and password managers support this (it needs the PRF feature; Bitwarden's browser extension, for example,
does not have it, so its passkeys sign you in but you still enter your password). Passkeys that do are marked
**Unlocks notes**; for others choose **Unlock notes…**. Anyone who can use such a passkey can read your notes, so keep it on devices you trust. The unlock
screen then offers **Unlock with a passkey** too.

Passkeys need the site's HTTPS address. Removing one there stops it working here; delete it from your device or
password manager as well.`,
  },
  {
    id: "backup",
    title: "Backing up and restoring",
    body: `Under [Settings → Backup & data](/settings/data), **Export** downloads your notes as a ZIP file of Markdown, plain
text or JSON, with your files, in folders by year, month or day. It is a good idea to keep a copy somewhere safe.
Exports are not encrypted, so store them with care.

**Restore** brings notes back from such a file, even on another Maple Notes server. Notes keep their dates, pins,
archive state, labels and files, and notes you already have are skipped, so restoring twice does no harm. A label is
matched by name to one you already have, or created in the colour it had. You can also add
single Markdown, text or JSON files as notes.

To start over, **Delete all notes and files**, in the same place, deletes everything you wrote and uploaded at once,
labels and the trash included, after you confirm your password. Your account, password, settings and encryption stay. This cannot be undone, so export
first if you might want your notes back.`,
  },
  {
    id: "https",
    title: "Opening Maple Notes from other devices",
    body: `Maple Notes encrypts your password and notes in your browser, and browsers only allow that on secure (HTTPS)
pages, or on the server itself as \`localhost\`. If you open it at an address like \`http://192.168.1.20:8088\`, it
explains this instead of signing you in. Ask whoever runs your server for its HTTPS address.`,
  },
  {
    id: "storage",
    title: "How much you store",
    body: `[Settings → Account](/settings/account) shows how much space your notes and files take, with how many of each.
Archived notes, the trash and files count too; deleting them for good frees the space. Only you see your own usage: administrators see
the server's totals, never yours.

Your administrator may limit how much each account stores. Settings then shows how much of it you use, and warns you
when it is almost full. Once it is full, new files, notes and longer edits are not saved until you delete something
(or the administrator allows more); nothing you already have is lost, and you can still delete, archive and export.`,
  },
  {
    id: "shortcuts",
    title: "Keyboard shortcuts",
    body: `| Keys | What they do |
|---|---|
| Ctrl+Enter / ⌘+Enter | Post or save the note you are writing |
| Esc | Cancel an edit, or close a dialog or the picture viewer |
| Ctrl+B / ⌘+B | Bold |
| Ctrl+I / ⌘+I | Italic |
| Ctrl+K / ⌘+K | Link |
| Ctrl+Shift+F / ⌘+Shift+F | Open or close the full screen editor |
| N | On Home or Quick notes, start a new note (same as the + button) |
| / | On Home or Quick notes, search notes |
| ← → | Previous and next picture in the viewer |`,
  },
  {
    id: "admins",
    title: "For administrators",
    body: `The first account on a server is its administrator. Under [Settings → Administration](/settings/admin) you can let
visitors create accounts, limit how much each account can store, disable or remove accounts, and make others
administrators. **Turn off two-factor** helps someone who lost both their phone and their recovery codes; their
password is still needed, so check first that the request really comes from them.

**Require two-factor sign-in or a passkey for** chooses who must have a second factor: nobody, administrators or
everyone. It applies at once, also to devices already signed in: an account it covers that has neither can only set
one up or sign out until it has. To require it for administrators, set one up on your own account first. While it
applies to an account whose only second factor is two-factor sign-in, **Turn off two-factor** is not offered for it;
change the rule first, or let the owner add a passkey. A new server suggests requiring it for administrators after the
first account is created, and changes to the rule are in the audit log. **Compact database** gives the space that deleted notes leave in the database back to the disk, and
**Name and icon** gives the app your own name and picture, on the sign-in page too. Administrators manage accounts, but they can never read anyone's notes through the app, nor see how
much an account stores.

The **Audit log** at the bottom of the page lists, newest first, who signed in (with a password or a passkey), sign-ins
that were refused and why, what administrators changed (the server's settings and other accounts), and the changes
people made to their own sign-in: a new password, two-factor sign-in turned on or off, new recovery codes, passkeys
added or removed, a new recovery key, a different encryption mode, and signing out everywhere. Each entry has its time
and the address it came from; choose **Failed sign-ins** to spot someone guessing passwords, or **Security changes**
for people's own changes. Entries are kept for 180 days. Each entry is sealed together with the one before it, so an
entry changed or deleted directly in the database can be found: **Check the log**, above the list, goes through every
entry and says either that the log is intact or which entry was the first to be changed (or follows one that was
deleted). Entries written before version 1.22 were not sealed and are counted separately. If the check finds a
problem, keep a copy of the data folder before anything else changes. Whoever runs the server can also have every
entry copied to the server's output as it happens.`,
  },
  {
    id: "server-backups",
    title: "Backing up the whole server",
    body: `Administrators can have a copy of the whole server made every night: every account's notes and files, the
settings and the audit log. **Backup to a folder**, under [Settings → Administration](/settings/admin), writes it to a
folder that whoever runs the server has mounted into the container and named with \`MAPLE_BACKUP_DIR\`, usually a
shared folder on a NAS or another computer. Until that is done the card says **Not set up**; the share's address and
password stay in the Docker or Portainer settings, never in Maple Notes.

The card shows the folder and whether it is **Connected**, with the space left. **Check folder** writes a small test
file there, reads it back and deletes it, and says in plain words what went wrong if it could not. **Turn on daily
backups** picks the time, at first 03:00 in your own time zone (UTC when yours is Automatic). Each copy is one file
with a list of checksums; it is read back and checked after writing unless you turn that off. Maple Notes keeps 7
daily, 4 weekly and 12 monthly copies and only ever deletes copies it wrote itself; if it may not delete, it says so
and keeps them. **Back up now** makes a copy at once, and **Stop** ends a running one without leaving a partial file.

If backups fail twice in a row, or none has worked for 36 hours, administrators see a red banner on every page and get
a notification on devices where notifications are on, at most once a day, and one more when backups work again. The
master key is never in a copy: keep it in your password manager, since a copy cannot be opened without it. Restoring is
done by hand, as the docs on backups describe.`,
  },
];
