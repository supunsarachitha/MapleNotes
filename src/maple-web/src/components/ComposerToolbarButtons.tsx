import { Paperclip, Smile, Sticker as StickerIcon } from "lucide-react";
import type { NoteMood } from "../lib/types";
import { MOOD_EMOJI } from "./MoodPicker";
import { IconButton } from "./ui";
import type { Dispatch, RefObject, SetStateAction } from "react";

/** The composer's own toolbar buttons after the formatting ones: stickers, mood and attach (with its hidden file input). */
export function ComposerToolbarButtons({
  fileInput,
  addFiles,
  offersStickers,
  offersMood,
  picker,
  setPicker,
  pickerId,
  mood,
}: {
  fileInput: RefObject<HTMLInputElement | null>;
  addFiles: (list: FileList | File[]) => void;
  offersStickers: boolean;
  offersMood: boolean;
  picker: "mood" | "stickers" | null;
  setPicker: Dispatch<SetStateAction<"mood" | "stickers" | null>>;
  pickerId: string;
  mood: NoteMood | null;
}) {
  return (
    <>
      <input
        ref={fileInput}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => {
          if (event.target.files) addFiles(event.target.files);
          event.target.value = "";
        }}
      />
      {offersStickers && (
        <IconButton
          label="Stickers"
          aria-expanded={picker === "stickers"}
          aria-controls={`${pickerId}-stickers`}
          onClick={() => setPicker((open) => (open === "stickers" ? null : "stickers"))}
        >
          <StickerIcon className="size-5" />
        </IconButton>
      )}
      {offersMood && (
        <IconButton
          label={mood ? `Mood: ${mood}` : "Mood"}
          aria-expanded={picker === "mood"}
          aria-controls={`${pickerId}-mood`}
          onClick={() => setPicker((open) => (open === "mood" ? null : "mood"))}
        >
          {mood ? (
            <span aria-hidden="true" className="text-xl leading-none">
              {MOOD_EMOJI[mood]}
            </span>
          ) : (
            <Smile className="size-5" />
          )}
        </IconButton>
      )}
      <IconButton label="Attach files" onClick={() => fileInput.current?.click()}>
        <Paperclip className="size-5" />
      </IconButton>
    </>
  );
}
