import { Monitor, Moon, Sun, TriangleAlert } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { ACCENT_COLORS } from "../lib/appearance";
import { useDailyTemplate } from "../lib/daily";
import { calendarDay, deviceTimeZone, formatDate } from "../lib/dates";
import { usePreferences, useUpdatePreferences } from "../lib/preferences";
import { useAuthStatus } from "../lib/queries";
import { settingAnchor } from "../lib/settingsSearch";
import { PHOTO_PRESETS } from "../lib/shrinkPhoto";
import { splitTitle } from "../lib/titles";
import {
  ACCENTS,
  DATE_FORMATS,
  MENU_TEXT_SIZES,
  NOTE_TEXT_SIZES,
  TRASH_DAY_CHOICES,
  PHOTO_SIZES,
  THEMES,
  WEEK_STARTS,
  type DateFormat,
  type PhotoSize,
  type TrashDays,
  type Preferences,
  type WeekStart,
} from "../lib/types";
import { ConfirmDialog } from "./ConfirmDialog";
import { MenuOrderEditor } from "./MenuOrderEditor";
import { OfflineCopySection } from "./OfflineCopySection";
import { StickerPacksSetting } from "./StickerPacksSetting";
import { useToast } from "./Toaster";
import { Section, Switch, cn } from "./ui";

/** A switch with its label and explanation, for one preference. */
export function PreferenceSwitch({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div id={settingAnchor(label)} className="flex items-start gap-4 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p id={id} className="mt-0.5 text-sm text-stone-600 dark:text-stone-300">
          {description}
        </p>
      </div>
      <Switch label={label} describedBy={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

/** Saves preference changes, telling the user when one could not be saved (it is then undone). */
export function useSavePreferences() {
  const update = useUpdatePreferences();
  const toast = useToast();
  return (changes: Partial<Preferences>) =>
    update.mutate(changes, { onError: () => toast.error("Your setting could not be saved. Please try again.") });
}

const THEME_ICONS = { System: Monitor, Light: Sun, Dark: Moon } as const;

/** Light or dark, the accent colour, the first day of the week and the menu's text size; saved for the account, so every device looks the same. */
export function AppearanceSection() {
  const id = useId();
  const preferences = usePreferences();
  const save = useSavePreferences();

  return (
    <Section title="Appearance">
      <fieldset id={settingAnchor("Theme")}>
        <legend className="mb-2 text-sm font-medium">Theme</legend>
        <div className="grid grid-cols-3 gap-2">
          {THEMES.map((theme) => {
            const Icon = THEME_ICONS[theme];
            return (
              <label
                key={theme}
                className={cn(
                  "flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-maple-500",
                  preferences.theme === theme
                    ? "border-maple-600 bg-maple-50 font-medium text-maple-700 dark:border-maple-500 dark:bg-maple-600/15 dark:text-maple-400"
                    : "border-stone-200 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800",
                )}
              >
                <input
                  type="radio"
                  name="theme"
                  value={theme}
                  checked={preferences.theme === theme}
                  onChange={() => save({ theme })}
                  className="sr-only"
                />
                <Icon className="size-4" aria-hidden="true" />
                {theme === "System" ? "Device" : theme}
              </label>
            );
          })}
        </div>
        <p className="mt-1.5 text-sm text-stone-600 dark:text-stone-300">Device follows your phone or computer's light or dark setting.</p>
      </fieldset>

      <fieldset id={settingAnchor("Accent colour")} className="mt-5">
        <legend className="mb-2 text-sm font-medium">Accent colour</legend>
        <div className="flex flex-wrap gap-3">
          {ACCENTS.map((accent) => (
            <label key={accent} className="flex cursor-pointer flex-col items-center gap-1 text-xs text-stone-600 dark:text-stone-300">
              <input
                type="radio"
                name="accent"
                value={accent}
                checked={preferences.accent === accent}
                onChange={() => save({ accent })}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                style={{ backgroundColor: ACCENT_COLORS[accent] }}
                className={cn(
                  "size-9 rounded-full ring-offset-2 ring-offset-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-stone-500 dark:ring-offset-stone-900",
                  preferences.accent === accent ? "ring-2 ring-stone-900 dark:ring-stone-100" : "",
                )}
              />
              {accent}
            </label>
          ))}
        </div>
      </fieldset>

      <div id={settingAnchor("Week starts on")} className="mt-5">
        <label htmlFor={`${id}-week`} className="mb-2 block text-sm font-medium">
          Week starts on
        </label>
        <select
          id={`${id}-week`}
          value={preferences.weekStart}
          onChange={(event) => save({ weekStart: event.target.value as WeekStart })}
          className="h-11 w-full max-w-xs rounded-xl border border-stone-300 bg-white px-3 text-sm dark:border-stone-700 dark:bg-stone-950"
        >
          {WEEK_STARTS.map((day) => (
            <option key={day} value={day}>
              {day === "Auto" ? "Automatic (from your language settings)" : day}
            </option>
          ))}
        </select>
        <p className="mt-1.5 text-sm text-stone-600 dark:text-stone-300">For the calendars and the weekly habit chart.</p>
      </div>

      <TimeZoneSetting value={preferences.timeZone} onChange={(timeZone) => save({ timeZone })} />
        <fieldset id={settingAnchor("Note text size")} className="mt-5">
        <legend className="mb-2 text-sm font-medium">Note text size</legend>
        <div className="grid grid-cols-3 gap-2">
          {NOTE_TEXT_SIZES.map((size) => (
            <label
              key={size}
              className={cn(
                "flex cursor-pointer items-center justify-center rounded-xl border px-3 py-2.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-maple-500",
                size === "Small" ? "text-[13px]" : size === "Large" ? "text-[17px]" : "text-[15px]",
                preferences.noteTextSize === size
                  ? "border-maple-600 bg-maple-50 font-medium text-maple-700 dark:border-maple-500 dark:bg-maple-600/15 dark:text-maple-400"
                  : "border-stone-200 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800",
              )}
            >
              <input
                type="radio"
                name="noteTextSize"
                value={size}
                checked={preferences.noteTextSize === size}
                onChange={() => save({ noteTextSize: size })}
                className="sr-only"
              />
              {size}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-sm text-stone-600 dark:text-stone-300">
          The size of your notes, todo items and habits on every device. The box you write in stays large enough for
          phones not to zoom in.
        </p>
      </fieldset>
        <fieldset id={settingAnchor("Menu text size")} className="mt-5">
        <legend className="mb-2 text-sm font-medium">Menu text size</legend>
        <div className="grid grid-cols-3 gap-2">
          {MENU_TEXT_SIZES.map((size) => (
            <label
              key={size}
              className={cn(
                "flex cursor-pointer items-center justify-center rounded-xl border px-3 py-2.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-maple-500",
                size === "Small" ? "text-[13px]" : size === "Large" ? "text-[17px]" : "text-[15px]",
                preferences.menuTextSize === size
                  ? "border-maple-600 bg-maple-50 font-medium text-maple-700 dark:border-maple-500 dark:bg-maple-600/15 dark:text-maple-400"
                  : "border-stone-200 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800",
              )}
            >
              <input
                type="radio"
                name="menuTextSize"
                value={size}
                checked={preferences.menuTextSize === size}
                onChange={() => save({ menuTextSize: size })}
                className="sr-only"
              />
              {size}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-sm text-stone-600 dark:text-stone-300">The size of the items in the side menu.</p>
      </fieldset>
    </Section>
  );
}

/** The side menu: its items in order, each shown or hidden, and the calendar below them. */
export function MenuSection() {
  const preferences = usePreferences();
  const save = useSavePreferences();

  return (
    <>
      <Section title="Menu items" description="Arrange the side menu's items the way you use them, and hide the ones you don't. It follows you to every device.">
        <MenuOrderEditor />
      </Section>
      <Section title="Below the menu">
        <PreferenceSwitch
          label="Calendar"
          description="A month calendar in the side menu. Days with notes are marked; choose one to see its notes."
          checked={preferences.calendar}
          onChange={(calendar) => save({ calendar })}
        />
      </Section>
    </>
  );
}

const PHOTO_SIZE_HINTS: Record<PhotoSize, string> = {
  Large: "Sharp on large screens",
  Medium: "Fine on laptops and phones",
  Small: "Smallest files, fine on phones",
};

/** How far photos shrink: a few sizes, like the photo quality choices of messaging apps, rather than a raw ratio. */
function PhotoSizeChoice({ value, onChange }: { value: PhotoSize; onChange: (size: PhotoSize) => void }) {
  return (
    <fieldset id={settingAnchor("Photo size")} className="mt-3">
      <legend className="text-sm font-medium">Photo size</legend>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {PHOTO_SIZES.map((size) => (
          <label
            key={size}
            className={cn(
              "flex cursor-pointer flex-col items-center rounded-xl border px-2 py-2.5 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-maple-500",
              value === size
                ? "border-maple-600 bg-maple-50 text-maple-700 dark:border-maple-500 dark:bg-maple-600/15 dark:text-maple-400"
                : "border-stone-200 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800",
            )}
          >
            <input type="radio" name="photoSize" value={size} checked={value === size} onChange={() => onChange(size)} className="sr-only" />
            <span className="text-sm font-medium">{size}</span>
            <span className="text-xs text-stone-500 dark:text-stone-400">{PHOTO_PRESETS[size].maxSide.toLocaleString()} px</span>
          </label>
        ))}
      </div>
      <p className="mt-1.5 text-sm text-stone-600 dark:text-stone-300">
        {PHOTO_SIZE_HINTS[value]}: at most {PHOTO_PRESETS[value].maxSide.toLocaleString()} pixels on the longest side. Smaller sizes
        also save at a lower quality.
      </p>
    </fieldset>
  );
}

/** Which pages and tools the app shows. Turning one off hides it but keeps its notes. */
/** Which note new daily notes start with, if any; a note becomes the template from its ⋯ menu. */
function DailyTemplateSetting({ onClear }: { onClear: () => void }) {
  const template = useDailyTemplate();
  const name = template.note ? splitTitle(template.note.content).title || firstLine(template.note.content) : "";
  return (
    <div id={settingAnchor("Daily-note template")} className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">Daily-note template</p>
        <p className="text-sm text-stone-600 dark:text-stone-300">
          {template.id === "" ? (
            <>New daily notes start empty. To start them with a note's text, choose “Use as daily-note template” from that note's ⋯ menu.</>
          ) : template.note ? (
            <>
              New daily notes start with the text of <span className="font-medium">“{name || "an empty note"}”</span>.
            </>
          ) : template.pending ? (
            "Loading…"
          ) : template.failed ? (
            "The template note could not be loaded."
          ) : (
            "The template note was deleted or is in the trash, so new daily notes start empty."
          )}
        </p>
      </div>
      {template.id !== "" && (
        <button
          type="button"
          onClick={onClear}
          className="shrink-0 text-sm font-medium text-maple-700 underline-offset-2 hover:underline dark:text-maple-400"
        >
          Stop using
        </button>
      )}
    </div>
  );
}

const firstLine = (content: string) => {
  const line = content.split("\n").find((candidate) => candidate.trim()) ?? "";
  return line.length > 60 ? `${line.slice(0, 60)}…` : line.trim();
};

/** Daily notes, moods and stickers: optional extras where you write. */
export function WritingExtrasSection() {
  const preferences = usePreferences();
  const save = useSavePreferences();

  return (
    <Section title="Extras" description="Optional tools for what you write. Turning one off hides it; nothing is deleted.">
      <div className="divide-y divide-stone-100 dark:divide-stone-800">
        <PreferenceSwitch
          label="Daily notes"
          description="Show today's note at the top of Home, titled with the date. It is saved the first time you write in it, so days you skip leave no empty notes."
          checked={preferences.dailyNotes}
          onChange={(dailyNotes) => save({ dailyNotes })}
        />
        {preferences.dailyNotes && <DailyTemplateSetting onClear={() => save({ dailyNoteTemplate: "" })} />}
        <PreferenceSwitch
          label="Mood tracker"
          description="A smiley button where you write a note or quick note: choose one of five smilies for how you feel, and it shows on the note. Turning it off hides the smilies; the moods you chose are kept."
          checked={preferences.moodTracker}
          onChange={(moodTracker) => save({ moodTracker })}
        />
        <PreferenceSwitch
          label="Stickers"
          description="A sticker button where you write a note or quick note: add stickers from the sticker packs in this browser. Turning it off hides the button; stickers already on your notes stay."
          checked={preferences.stickers}
          onChange={(stickers) => save({ stickers })}
        />
        {preferences.stickers && <StickerPacksSetting />}
      </div>
    </Section>
  );
}

/** The trash, photo uploads and link previews. */
export function NotesFilesSection() {
  const preferences = usePreferences();
  const save = useSavePreferences();
  const status = useAuthStatus().data;
  const endToEnd = status?.user?.encryptionMode === "EndToEnd";
  const [confirmPreviews, setConfirmPreviews] = useState(false);

  return (
    <>
      <Section title="Deleting, photos and links">
        <div className="divide-y divide-stone-100 dark:divide-stone-800">
          <PreferenceSwitch
            label="Trash"
            description="Deleted notes go to the trash, where you can restore them; it is in Settings → Backup & data. Off, deleting is immediate and permanent."
            checked={preferences.trash}
            onChange={(trash) => save({ trash })}
          />
          {preferences.trash && (
            <div id={settingAnchor("Keep deleted notes")} className="py-3">
              <label htmlFor="trash-days" className="text-sm font-medium">
                Keep deleted notes
              </label>
              <select
                id="trash-days"
                value={preferences.trashDays}
                onChange={(event) => save({ trashDays: Number(event.target.value) as TrashDays })}
                className="mt-1.5 h-11 w-full max-w-xs rounded-xl border border-stone-300 bg-white px-3 text-sm dark:border-stone-700 dark:bg-stone-950"
              >
                {TRASH_DAY_CHOICES.map((days) => (
                  <option key={days} value={days}>
                    {days === 0 ? "Until I empty the trash" : days === 365 ? "1 year" : `${days} days`}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-sm text-stone-600 dark:text-stone-300">
                Applies to what is already in the trash too: a shorter time deletes older notes there within the hour.
              </p>
            </div>
          )}
          <div className="py-3 first:pt-0 last:pb-0">
            <PreferenceSwitch
              label="Shrink photos before uploading"
              description="Large photos are resized and saved as WebP, or as JPEG where the browser cannot save WebP, often a tenth of the size or less. Their location and camera details are left out too. Animated pictures, and photos already uploaded, stay as they are."
              checked={preferences.shrinkPhotos}
              onChange={(shrinkPhotos) => save({ shrinkPhotos })}
            />
            {preferences.shrinkPhotos && (
              <PhotoSizeChoice value={preferences.photoSize} onChange={(photoSize) => save({ photoSize })} />
            )}
          </div>
          {status?.linkPreviewsAvailable && (
            <PreferenceSwitch
              label="Link previews"
              description={
                <>
                  Show the title and description of links in your notes.
                  <span className="mt-1 flex items-start gap-1.5 text-amber-800 dark:text-amber-300">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span>
                      Privacy cost: this server visits each linked page, so it learns which links you save
                      {endToEnd ? <strong> — even though your notes are end-to-end encrypted</strong> : null}.
                    </span>
                  </span>
                </>
              }
              checked={preferences.linkPreviews}
              // Turning previews on asks first; turning them off is immediate.
              onChange={(linkPreviews) => (linkPreviews ? setConfirmPreviews(true) : save({ linkPreviews: false }))}
            />
          )}
        </div>
      </Section>

      <OfflineCopySection />

      <ConfirmDialog
        open={confirmPreviews}
        onOpenChange={setConfirmPreviews}
        title="Turn on link previews?"
        description={
          <>
            <p>To show a preview, this server visits every link in the notes you open. That means:</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                The server learns the addresses you save.
                {endToEnd && <strong> Your notes are end-to-end encrypted, but the links in them would no longer be private from the server.</strong>}
              </li>
              <li>The sites you link to see a visit from the server, though not from you.</li>
              <li>A link can make the server fetch a page you did not mean to open. The server only visits public web addresses.</li>
            </ul>
            <p className="mt-2">You can turn previews off again at any time.</p>
          </>
        }
        confirmLabel="Turn on"
        onConfirm={() => {
          setConfirmPreviews(false);
          save({ linkPreviews: true });
        }}
      />
    </>
  );
}

/** Titles, and dates in titles and daily notes; then how writing and editing behave. */
export function WritingSection() {
  const preferences = usePreferences();
  const save = useSavePreferences();
  const formatId = useId();
  const today = calendarDay();

  return (
    <Section title="Titles and dates">
      <div className="divide-y divide-stone-100 dark:divide-stone-800">
        <PreferenceSwitch
          label="Note titles"
          description="Add a title field when you write. The title is saved as the note's first line, as a heading, so it also appears in searches and exports."
          checked={preferences.noteTitles}
          onChange={(noteTitles) => save({ noteTitles })}
        />
        <PreferenceSwitch
          label="Start titles with today's date"
          description={preferences.noteTitles ? "New notes get today's date as their title, which you can change." : "Turn on note titles to use this."}
          checked={preferences.dateInTitles}
          disabled={!preferences.noteTitles}
          onChange={(dateInTitles) => save({ dateInTitles })}
        />
        <PreferenceSwitch
          label="Titles on quick notes"
          description={preferences.noteTitles ? "Quick notes get a title field too." : "Turn on note titles to use this."}
          checked={preferences.quickNoteTitles}
          disabled={!preferences.noteTitles}
          onChange={(quickNoteTitles) => save({ quickNoteTitles })}
        />
        <div id={settingAnchor("Date format")} className="flex flex-col gap-1.5 py-3 last:pb-0">
          <label htmlFor={formatId} className="text-sm font-medium">
            Date format
          </label>
          <select
            id={formatId}
            value={preferences.dateFormat}
            onChange={(event) => save({ dateFormat: event.target.value as DateFormat })}
            className="h-11 rounded-xl border border-stone-300 bg-white px-3 text-base dark:border-stone-700 dark:bg-stone-950"
          >
            {DATE_FORMATS.map((format) => (
              <option key={format} value={format}>
                {formatDate(today, format)}
              </option>
            ))}
          </select>
          <p className="text-sm text-stone-600 dark:text-stone-300">Used for dates in titles and for daily notes.</p>
        </div>
      </div>
    </Section>
  );
}

/** How writing and editing behave: tag suggestions and double-tap to edit. */
export function EditingSection() {
  const preferences = usePreferences();
  const save = useSavePreferences();

  return (
    <Section title="Editing">
      <div className="divide-y divide-stone-100 dark:divide-stone-800">
        <PreferenceSwitch
          label="Open the editor in full screen"
          description="Editing a note, or clicking into the Today or Quick notes box, opens the distraction-free full screen view. Esc closes it."
          checked={preferences.openFullScreen}
          onChange={(openFullScreen) => save({ openFullScreen })}
        />
        <PreferenceSwitch
          label="Suggest tags while typing"
          description="When you type # in a note, your existing tags that match are offered; choose one with the arrows and Enter, or tap it."
          checked={preferences.tagSuggestions}
          onChange={(tagSuggestions) => save({ tagSuggestions })}
        />
        <PreferenceSwitch
          label="Double-tap to edit"
          description="Double-tap a note, or double-click it, to start editing it. Its ⋯ menu still has Edit too."
          checked={preferences.doubleTapToEdit}
          onChange={(doubleTapToEdit) => save({ doubleTapToEdit })}
        />
        <PreferenceSwitch
          label="Add the time when a note opens"
          description="On Home, a new note from the + button starts with the current time, and a note opened for editing gets a blank line and the time at its end. If you write nothing, the time is left out."
          checked={preferences.stampTimeOnOpen}
          onChange={(stampTimeOnOpen) => save({ stampTimeOnOpen })}
        />
      </div>
    </Section>
  );
}

/** Every IANA time zone this browser knows, or a short list where it cannot list them. */
function timeZones(): string[] {
  const list = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  return list.length > 0 ? list : ["UTC", "Europe/London", "Europe/Paris", "America/New_York", "America/Toronto", "America/Los_Angeles", "Asia/Colombo", "Asia/Tokyo", "Australia/Sydney"];
}

/** "Asia/Colombo" → "Asia / Colombo", "America/Argentina/Buenos_Aires" → "America / Argentina / Buenos Aires". */
const zoneName = (zone: string) => zone.replaceAll("_", " ").replaceAll("/", " / ");

/** Automatic (each device's own time zone) or one time zone for every device. */
function TimeZoneSetting({ value, onChange }: { value: string; onChange: (zone: string) => void }) {
  const id = useId();
  const device = deviceTimeZone();
  const zones = timeZones();
  // A zone saved on another device that this browser does not list is still shown as the choice.
  const options = value && !zones.includes(value) ? [value, ...zones] : zones;
  return (
    <div id={settingAnchor("Time zone")} className="mt-5">
      <label htmlFor={id} className="mb-2 block text-sm font-medium">
        Time zone
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 w-full max-w-xs rounded-xl border border-stone-300 bg-white px-3 text-sm dark:border-stone-700 dark:bg-stone-950"
      >
        <option value="">Automatic (this device: {zoneName(device)})</option>
        {options.map((zone) => (
          <option key={zone} value={zone}>
            {zoneName(zone)}
          </option>
        ))}
      </select>
      <p className="mt-1.5 text-sm text-stone-600 dark:text-stone-300">
        For dates and times, today's daily note, habits and the calendars. Automatic uses each device's own time zone;
        choose one to use the same on every device.
      </p>
    </div>
  );
}
