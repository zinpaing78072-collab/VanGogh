import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { invoke } from "../../bridge/bridge";
import type { LlmSettingsReply } from "../../bridge/types";
import { closeSettings } from "../../app/actions";
import { signOut } from "../../hooks/useAccount";
import {
  setHiatusEnabled,
  setHiatusKeepMusic,
  useHiatusState,
} from "../../app/hiatus";
import { useStore } from "../../app/store";
import { cn } from "../../lib/cn";
import { messageOf } from "../../lib/format";
import { SEEK_STEPS } from "../../lib/playerPrefs";
import type { ReaderLayout, ReaderPaper } from "../../lib/readerPrefs";
import { usePlayerPrefs } from "../../hooks/usePlayerPrefs";
import { useReaderPrefs } from "../../hooks/useReaderPrefs";
import {
  BACKDROP_BLUR,
  BACKDROP_BRIGHTNESS,
  DEFAULT_BACKDROP,
  chooseTheme,
  openThemeCard,
  saveBackdrop,
  setBackdrop,
  useTheme,
  type BackdropTuning,
} from "../../theme/theme";
import {
  resetMiniPlayerPosition,
  setMiniStopOnClose,
  setMiniVisualizer,
  showMiniPlayer,
  useMiniPlayer,
} from "../mymusic/miniPlayer";
import { myMusicPlayer, usePlayerValue } from "../mymusic/transport";
import { MUSIC_RATES } from "../mymusic/musicPrefs";
import {
  EQ_BANDS,
  EQ_PRESETS,
  setEqBand,
  setEqEnabled,
  setEqPreset,
  useEqualizer,
} from "../mymusic/equalizer";
import {
  clearLocalFiles,
  importMusicFiles,
  importMusicFolder,
  useLocalLibrary,
} from "../mymusic/localLibrary";
import { VIZ_MODES } from "../mymusic/visualizer/visualizer";
import {
  setVisualizerHud,
  setVisualizerMode,
  useVisualizerPrefs,
} from "../mymusic/visualizerPrefs";

/**
 * Settings: five tabs — General (Appearance, Background tuning, AI
 * recommendations, Account), Movie (the movie player's preferences), Song
 * (music volume and speed, the floating player, equalizer, visualizer defaults
 * and local music library), Book (PDF reading defaults) and Game (game hiatus
 * switches).
 *
 * The inputs are deliberately uncontrolled (refs + defaultValue). The preview
 * harness drives them the way a user's browser does — assign `.value`, dispatch
 * `input`, click Save in the same task — and a controlled field would hand the
 * submit handler the previous render's value. Reading the live DOM at submit
 * also matches the vanilla form, which never held the key in page state.
 *
 * The stored key never crosses the bridge: the load reply only says whether one
 * exists, and a blank save keeps it.
 */

const PRESETS: Record<string, string> = {
  groq: "https://api.groq.com/openai/v1",
};

const PLACEHOLDER_EMPTY = "gsk_…";
const PLACEHOLDER_STORED = "Key saved — type a new one to replace it";

function providerOf(value: string): string {
  const normalized = value.trim().replace(/\/+$/, "");
  return Object.keys(PRESETS).find((key) => PRESETS[key] === normalized) || "custom";
}

function clampNumber(value: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/** Temperature is decimal: 0.0–2.0, one step per tenth. */
function clampDecimal(value: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

interface Tone {
  text: string;
  tone: "" | "ok" | "error";
}

function AppearanceCard() {
  const { themes, theme, status, tone } = useTheme();

  return (
    <section className="settings-card" id="themeCard" aria-labelledby="themeCardTitle">
      <div className="settings-card-head">
        <div>
          <h2 className="settings-section-title" id="themeCardTitle">
            Appearance
          </h2>
          <p className="settings-section-sub">
            One skin for the whole app — grid, song detail and this page.
          </p>
        </div>
      </div>

      <div className="settings-field">
        <span className="settings-label" id="themeLabel">
          Theme
        </span>
        <div
          className="provider-chips"
          id="themeChips"
          role="group"
          aria-labelledby="themeLabel"
        >
          {themes.map((choice) => (
            <button
              key={choice.id}
              type="button"
              className="provider-chip theme-chip"
              data-theme-id={choice.id}
              aria-pressed={choice.id === theme}
              onClick={() => void chooseTheme(choice.id)}
            >
              {choice.label}
            </button>
          ))}
        </div>
        <p className="settings-hint">
          Saved as soon as you pick one, and remembered on the next launch.
        </p>
      </div>

      <p
        className={cn(
          "settings-status",
          tone === "error" && "is-error",
          tone === "ok" && "is-ok"
        )}
        id="themeStatus"
        role="status"
        aria-live="polite"
      >
        {status}
      </p>
    </section>
  );
}

const READER_LAYOUTS: { id: ReaderLayout; label: string }[] = [
  { id: "width", label: "Fit width" },
  { id: "page", label: "Fit page" },
  { id: "strip", label: "Long strip" },
];

const READER_PAPERS: { id: ReaderPaper; label: string }[] = [
  { id: "theme", label: "Theme" },
  { id: "dark", label: "Dark" },
  { id: "original", label: "Original" },
];

const BACKDROP_SAVE_DELAY_MS = 300;

function BackgroundCard() {
  const { theme, backdrops } = useTheme();
  const tuning = backdrops[theme] ?? DEFAULT_BACKDROP;
  const [error, setError] = useState("");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const change = (patch: Partial<BackdropTuning>) => {
    const next = { ...tuning, ...patch };
    setError("");
    setBackdrop(theme, next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void saveBackdrop(theme, next).catch((reason) => setError(messageOf(reason)));
    }, BACKDROP_SAVE_DELAY_MS);
  };

  const brightness = Math.round(tuning.brightness * 100);
  const blur = Math.round(tuning.blur);

  return (
    <section
      className="settings-card"
      id="backgroundCard"
      aria-labelledby="backgroundCardTitle"
    >
      <div className="settings-card-head">
        <div>
          <h2 className="settings-section-title" id="backgroundCardTitle">
            Background
          </h2>
          <p className="settings-section-sub">
            Brightness and blur for the backdrop behind the cards, per skin.
          </p>
        </div>
      </div>

      <div className="settings-field">
        <label className="settings-label" htmlFor="settingsBackdropBrightness">
          Brightness
        </label>
        <div className="settings-range-row">
          <input
            className="settings-range"
            id="settingsBackdropBrightness"
            type="range"
            min={BACKDROP_BRIGHTNESS.min * 100}
            max={BACKDROP_BRIGHTNESS.max * 100}
            step={BACKDROP_BRIGHTNESS.step * 100}
            value={brightness}
            aria-valuetext={`${brightness}%`}
            onChange={(event) => change({ brightness: Number(event.target.value) / 100 })}
          />
          <output
            className="settings-range-value"
            id="settingsBackdropBrightnessValue"
            htmlFor="settingsBackdropBrightness"
          >
            {brightness}%
          </output>
        </div>
      </div>

      <div className="settings-field">
        <label className="settings-label" htmlFor="settingsBackdropBlur">
          Blur
        </label>
        <div className="settings-range-row">
          <input
            className="settings-range"
            id="settingsBackdropBlur"
            type="range"
            min={BACKDROP_BLUR.min}
            max={BACKDROP_BLUR.max}
            step={BACKDROP_BLUR.step}
            value={blur}
            aria-valuetext={`${blur}px`}
            onChange={(event) => change({ blur: Number(event.target.value) })}
          />
          <output
            className="settings-range-value"
            id="settingsBackdropBlurValue"
            htmlFor="settingsBackdropBlur"
          >
            {blur}px
          </output>
        </div>
        <p className="settings-hint">
          Each skin remembers its own pair. The sun button in the header edits the same two
          sliders and follows a change here.
        </p>
      </div>

      <p
        className={cn("settings-status", error && "is-error")}
        id="backgroundStatus"
        role="status"
        aria-live="polite"
      >
        {error}
      </p>
    </section>
  );
}

function ReadingCard() {
  const [prefs, changePrefs] = useReaderPrefs();

  return (
    <section className="settings-card" id="readingCard" aria-labelledby="readingCardTitle">
      <div className="settings-card-head">
        <div>
          <h2 className="settings-section-title" id="readingCardTitle">
            Reading
          </h2>
          <p className="settings-section-sub">
            How a PDF opens in My Books. The reader's own settings strip shows the same
            choices.
          </p>
        </div>
      </div>

      <div className="settings-field">
        <span className="settings-label" id="readerLayoutLabel">
          Page fit
        </span>
        <div
          className="provider-chips"
          id="readerLayoutChips"
          role="group"
          aria-labelledby="readerLayoutLabel"
        >
          {READER_LAYOUTS.map((option) => (
            <button
              key={option.id}
              type="button"
              className="provider-chip"
              data-reader-layout={option.id}
              aria-pressed={prefs.layout === option.id}
              onClick={() => changePrefs({ layout: option.id })}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="settings-hint">
          Fit width and Fit page show one sheet; Long strip stacks every page in one scroll.
        </p>
      </div>

      <div className="settings-field">
        <span className="settings-label" id="readerPaperLabel">
          Paper
        </span>
        <div
          className="provider-chips"
          id="readerPaperChips"
          role="group"
          aria-labelledby="readerPaperLabel"
        >
          {READER_PAPERS.map((option) => (
            <button
              key={option.id}
              type="button"
              className="provider-chip"
              data-reader-paper={option.id}
              aria-pressed={prefs.paper === option.id}
              onClick={() => changePrefs({ paper: option.id })}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="settings-hint">
          Theme follows the active skin, Dark inverts the sheet for night reading, and
          Original keeps the PDF&apos;s own colours.
        </p>
      </div>

      <div className="settings-toggle">
        <div className="settings-toggle-copy">
          <span className="settings-label" id="readerFullWidthLabel">
            Widen the PDF
          </span>
          <p className="settings-hint">
            The reading pane takes the whole column and drops the book&apos;s detail rail.
          </p>
        </div>
        <label className="settings-switch">
          <input
            type="checkbox"
            id="readerFullWidth"
            aria-labelledby="readerFullWidthLabel"
            checked={prefs.fullWidth}
            onChange={(event) => changePrefs({ fullWidth: event.target.checked })}
          />
          <span className="settings-switch-track" aria-hidden="true" />
        </label>
      </div>
    </section>
  );
}

function PlaybackCard() {
  const mini = useMiniPlayer();
  const hasTrack = usePlayerValue((player) => player.track !== null);

  return (
    <section className="settings-card" id="playbackCard" aria-labelledby="playbackCardTitle">
      <div className="settings-card-head">
        <div>
          <h2 className="settings-section-title" id="playbackCardTitle">
            Playback
          </h2>
          <p className="settings-section-sub">
            The small player that stays on screen after you leave My Music.
          </p>
        </div>
      </div>

      <div className="settings-toggle">
        <div className="settings-toggle-copy">
          <span className="settings-label" id="miniStopLabel">
            Stop music when the small player closes
          </span>
          <p className="settings-hint">
            When off, closing it only hides the window and playback keeps going.
          </p>
        </div>
        <label className="settings-switch">
          <input
            type="checkbox"
            id="miniStopOnClose"
            aria-labelledby="miniStopLabel"
            checked={mini.stopOnClose}
            onChange={(event) => setMiniStopOnClose(event.target.checked)}
          />
          <span className="settings-switch-track" aria-hidden="true" />
        </label>
      </div>

      <div className="settings-toggle">
        <div className="settings-toggle-copy">
          <span className="settings-label" id="miniVizLabel">
            Show the visualizer in the small player
          </span>
          <p className="settings-hint">
            The same spectrum as Now playing, sized for the floating window.
          </p>
        </div>
        <label className="settings-switch">
          <input
            type="checkbox"
            id="miniVisualizer"
            aria-labelledby="miniVizLabel"
            checked={mini.visualizer}
            onChange={(event) => setMiniVisualizer(event.target.checked)}
          />
          <span className="settings-switch-track" aria-hidden="true" />
        </label>
      </div>

      <div className="settings-toggle-actions">
        <button
          type="button"
          className="settings-btn"
          id="showMiniPlayer"
          disabled={!hasTrack}
          title={hasTrack ? "Show the floating player now" : "Play a track first"}
          onClick={showMiniPlayer}
        >
          Show small player
        </button>
        <button
          type="button"
          className="settings-btn"
          id="resetMiniPlayerPosition"
          onClick={resetMiniPlayerPosition}
        >
          Reset position
        </button>
      </div>
    </section>
  );
}

function HiatusCard() {
  const hiatus = useHiatusState();

  return (
    <section className="settings-card" id="hiatusCard" aria-labelledby="hiatusCardTitle">
      <div className="settings-card-head">
        <div>
          <h2 className="settings-section-title" id="hiatusCardTitle">
            Game hiatus
          </h2>
          <p className="settings-section-sub">
            What Van Gogh does while a game from My Games is running.
          </p>
        </div>
      </div>

      <div className="settings-toggle">
        <div className="settings-toggle-copy">
          <span className="settings-label" id="hiatusEnabledLabel">
            Hide Van Gogh while a game is running
          </span>
          <p className="settings-hint">
            The app is replaced by one flat Now playing panel, so the game keeps the
            CPU and GPU. Show Van Gogh brings the app back for the rest of that session.
            The Zzz button beside Settings parks the app by hand.
          </p>
        </div>
        <label className="settings-switch">
          <input
            type="checkbox"
            id="hiatusEnabled"
            aria-labelledby="hiatusEnabledLabel"
            checked={hiatus.enabled}
            onChange={(event) => setHiatusEnabled(event.target.checked)}
          />
          <span className="settings-switch-track" aria-hidden="true" />
        </label>
      </div>

      <div className="settings-toggle">
        <div className="settings-toggle-copy">
          <span className="settings-label" id="hiatusMusicLabel">
            Keep music playing during hiatus
          </span>
          <p className="settings-hint">
            Off by default: hiatus pauses playback and stops the visualizer. Turn this on
            to keep the song going for the whole session.
          </p>
        </div>
        <label className="settings-switch">
          <input
            type="checkbox"
            id="hiatusKeepMusic"
            aria-labelledby="hiatusMusicLabel"
            checked={hiatus.keepMusic}
            onChange={(event) => setHiatusKeepMusic(event.target.checked)}
          />
          <span className="settings-switch-track" aria-hidden="true" />
        </label>
      </div>
    </section>
  );
}

function LlmForm() {
  const view = useStore((state) => state.view);
  const baseUrlRef = useRef<HTMLInputElement>(null);
  const modelRef = useRef<HTMLInputElement>(null);
  const apiKeyRef = useRef<HTMLInputElement>(null);
  const timeoutRef = useRef<HTMLInputElement>(null);
  const titlesRef = useRef<HTMLInputElement>(null);
  const temperatureRef = useRef<HTMLInputElement>(null);

  const [provider, setProvider] = useState("groq");
  const [hasStoredKey, setHasStoredKey] = useState(false);
  const storedKeyRef = useRef(false);
  const [revealed, setRevealed] = useState(false);
  const [canReveal, setCanReveal] = useState(false);
  const [configPath, setConfigPath] = useState("~/.van-gogh/llm.conf");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Tone>({ text: "", tone: "" });
  const loadToken = useRef(0);

  const paint = (reply: LlmSettingsReply | null | undefined) => {
    if (!reply) return;
    if (baseUrlRef.current) baseUrlRef.current.value = reply.baseUrl || "";
    if (modelRef.current) modelRef.current.value = reply.model || "";
    if (timeoutRef.current) timeoutRef.current.value = String(reply.timeoutSeconds || "");
    if (titlesRef.current) titlesRef.current.value = String(reply.titles || "");
    // 0 is a real temperature, so no `||` here — only a missing number clears it.
    if (temperatureRef.current) {
      temperatureRef.current.value = Number.isFinite(reply.temperature)
        ? String(reply.temperature)
        : "";
    }
    if (reply.configPath) setConfigPath(reply.configPath);

    setHasStoredKey(reply.hasApiKey === true);
    storedKeyRef.current = reply.hasApiKey === true;
    setRevealed(false);
    if (apiKeyRef.current) {
      apiKeyRef.current.value = "";
      apiKeyRef.current.placeholder =
        reply.hasApiKey === true ? PLACEHOLDER_STORED : PLACEHOLDER_EMPTY;
    }
    setCanReveal(reply.hasApiKey === true);
    setProvider(providerOf(reply.baseUrl || ""));
  };

  useEffect(() => {
    if (view !== "settings") return;
    const token = ++loadToken.current;
    void openThemeCard();

    void (async () => {
      setStatus({ text: "", tone: "" });
      try {
        const reply = await invoke("loadLlmSettings", {});
        if (token !== loadToken.current) return;
        if (reply && reply.status === "error") {
          setStatus({ text: reply.error || "Could not read the settings.", tone: "error" });
          return;
        }
        paint(reply);
      } catch (error) {
        if (token !== loadToken.current) return;
        setStatus({
          text: "Could not read the settings: " + messageOf(error),
          tone: "error",
        });
      }
    })();
    // paint is stable enough: it only writes refs and setters.
  }, [view]);

  // Native listeners, not React's synthetic onInput: the harness assigns
  // `.value` and dispatches a bare `input` event, and these derived flags must
  // follow the live DOM rather than a render that has not happened yet.
  useEffect(() => {
    const baseUrl = baseUrlRef.current;
    const apiKey = apiKeyRef.current;
    if (!baseUrl || !apiKey) return;

    const onBaseUrl = () => setProvider(providerOf(baseUrl.value));
    const onKey = () =>
      setCanReveal(apiKey.value.length > 0 || storedKeyRef.current);

    baseUrl.addEventListener("input", onBaseUrl);
    apiKey.addEventListener("input", onKey);
    return () => {
      baseUrl.removeEventListener("input", onBaseUrl);
      apiKey.removeEventListener("input", onKey);
    };
  }, []);

  const chooseProvider = (key: string) => {
    const preset = PRESETS[key];
    if (!preset) {
      // Custom is a state, not a value: focus the field so the next keystroke
      // is what makes the endpoint custom.
      baseUrlRef.current?.focus();
      baseUrlRef.current?.select();
      return;
    }
    if (baseUrlRef.current) baseUrlRef.current.value = preset;
    setProvider(key);
    baseUrlRef.current?.focus();
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;

    setSaving(true);
    setStatus({ text: "Saving…", tone: "" });

    try {
      const reply = await invoke("saveLlmSettings", {
        baseUrl: (baseUrlRef.current?.value ?? "").trim(),
        model: (modelRef.current?.value ?? "").trim(),
        apiKey: apiKeyRef.current?.value ?? "",
        timeoutSeconds: clampNumber(timeoutRef.current?.value ?? "", 60, 10, 300),
        titles: clampNumber(titlesRef.current?.value ?? "", 10, 1, 50),
        temperature: clampDecimal(temperatureRef.current?.value ?? "", 0.7, 0, 2),
      });

      if (reply && reply.status === "error") {
        setStatus({ text: reply.error || "Could not save the settings.", tone: "error" });
        return;
      }

      paint(reply);
      setStatus({
        text: "Saved. The next AI search uses these settings.",
        tone: "ok",
      });
    } catch (error) {
      setStatus({
        text: "Could not save the settings: " + messageOf(error),
        tone: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="settings-card" id="settingsForm" noValidate onSubmit={submit}>
      <div className="settings-card-head">
        <div>
          <h2 className="settings-section-title">AI recommendations</h2>
          <p className="settings-section-sub">
            The model composes the picks; the content sources resolve them into cards.
          </p>
        </div>
      </div>

      <div className="settings-field">
        <span className="settings-label" id="settingsProviderLabel">
          Provider
        </span>
        <div
          className="provider-chips"
          role="group"
          aria-labelledby="settingsProviderLabel"
        >
          {(["groq", "custom"] as const).map((key) => (
            <button
              key={key}
              type="button"
              className="provider-chip"
              data-provider={key}
              aria-pressed={provider === key}
              onClick={() => chooseProvider(key)}
            >
              {key === "groq" ? "Groq" : "Custom"}
            </button>
          ))}
        </div>
        <p className="settings-hint">
          Groq is the fastest free tier. Any OpenAI-compatible endpoint works —
          a preset only fills in the base URL.
        </p>
      </div>

      <div className="settings-field">
        <label className="settings-label" htmlFor="settingsBaseUrl">
          Base URL
        </label>
        <input
          className="settings-input mono"
          id="settingsBaseUrl"
          name="baseUrl"
          type="url"
          ref={baseUrlRef}
          defaultValue="https://api.groq.com/openai/v1"
          spellCheck={false}
          autoComplete="off"
        />
      </div>

      <div className="settings-field">
        <label className="settings-label" htmlFor="settingsModel">
          Model
        </label>
        <input
          className="settings-input mono"
          id="settingsModel"
          name="model"
          type="text"
          ref={modelRef}
          defaultValue="llama-3.3-70b-versatile"
          spellCheck={false}
          autoComplete="off"
        />
        <p className="settings-hint">
          The provider's model id. Free tiers rotate often, so a stale id fails on the
          first AI search.
        </p>
      </div>

      <div className="settings-field">
        <label className="settings-label" htmlFor="settingsApiKey">
          API key
        </label>
        <div className="settings-secret">
          <input
            className="settings-input mono"
            id="settingsApiKey"
            name="apiKey"
            type={revealed ? "text" : "password"}
            ref={apiKeyRef}
            placeholder={hasStoredKey ? PLACEHOLDER_STORED : PLACEHOLDER_EMPTY}
            autoComplete="off"
            spellCheck={false}
            aria-describedby="settingsKeyHint"
          />
          <button
            type="button"
            className="settings-reveal"
            id="settingsReveal"
            aria-pressed={revealed}
            aria-label={revealed ? "Hide API key" : "Show API key"}
            title={revealed ? "Hide API key" : "Show API key"}
            disabled={!canReveal}
            onClick={() => setRevealed((current) => !current)}
          >
            {revealed ? "Hide" : "Show"}
          </button>
        </div>
        <p className="settings-hint" id="settingsKeyHint">
          Stored in <code id="settingsPath">{configPath}</code>, never in the repository.
          Leave blank to keep the saved key.
        </p>
      </div>

      <div className="settings-row">
        <div className="settings-field">
          <label className="settings-label" htmlFor="settingsTimeout">
            Timeout (seconds)
          </label>
          <input
            className="settings-input"
            id="settingsTimeout"
            name="timeoutSeconds"
            type="number"
            min="10"
            max="300"
            step="5"
            ref={timeoutRef}
            defaultValue="30"
          />
          <p className="settings-hint">10–300. Groq answers in a second or two.</p>
        </div>
        <div className="settings-field">
          <label className="settings-label" htmlFor="settingsTitles">
            Titles per search
          </label>
          <input
            className="settings-input"
            id="settingsTitles"
            name="titles"
            type="number"
            min="1"
            max="50"
            step="1"
            ref={titlesRef}
            defaultValue="10"
          />
          <p className="settings-hint">1–50 picks, one catalog lookup each.</p>
        </div>
        <div className="settings-field">
          <label className="settings-label" htmlFor="settingsTemperature">
            Temperature
          </label>
          <input
            className="settings-input"
            id="settingsTemperature"
            name="temperature"
            type="number"
            min="0"
            max="2"
            step="0.1"
            ref={temperatureRef}
            defaultValue="0.7"
          />
          <p className="settings-hint">0–2. Higher invents more; 0.7 is the default.</p>
        </div>
      </div>

      <div className="settings-note">
        <h3 className="settings-note-title">One source of truth</h3>
        <p>
          Saved here, read on the next AI search — no restart, and no environment
          variable quietly overriding it.
        </p>
      </div>

      <p
        className={cn(
          "settings-status",
          status.tone === "error" && "is-error",
          status.tone === "ok" && "is-ok"
        )}
        id="settingsStatus"
        role="status"
        aria-live="polite"
      >
        {status.text}
      </p>

      <div className="settings-actions">
        <div className="settings-buttons">
          <button
            type="button"
            className="settings-btn"
            id="settingsCancel"
            onClick={closeSettings}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="settings-btn primary"
            id="settingsSave"
            disabled={saving}
          >
            Save
          </button>
        </div>
      </div>
    </form>
  );
}

/**
 * The one profile on this Mac, and the way out of it. Signing out closes the
 * session row; the gate then shows the sign-in form, and every list, favorite
 * and download stays where it is.
 */
function AccountCard() {
  const user = useStore((state) => state.account.user);
  const busy = useStore((state) => state.account.busy);
  const error = useStore((state) => state.account.error);

  return (
    <section className="settings-card" id="accountCard" aria-labelledby="accountCardTitle">
      <div className="settings-card-head">
        <div>
          <h2 className="settings-section-title" id="accountCardTitle">
            Account
          </h2>
          <p className="settings-section-sub">
            The profile on this Mac. Signing out keeps your lists, favorites and
            downloads here.
          </p>
        </div>
      </div>

      <div className="settings-row">
        <div className="settings-field">
          <span className="settings-label">Signed in as</span>
          <p className="settings-hint">
            <span id="accountSettingName">{user?.name ?? "—"}</span>
            {" · "}
            <span id="accountSettingEmail">{user?.email ?? "no address"}</span>
          </p>
        </div>
        <div className="settings-buttons">
          <button
            type="button"
            className="settings-btn"
            id="settingsSignOut"
            disabled={busy}
            onClick={() => void signOut()}
          >
            {busy ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>

      <p
        className={error ? "settings-status is-error" : "settings-status"}
        id="accountSettingStatus"
        role="status"
        aria-live="polite"
      >
        {error ?? ""}
      </p>
    </section>
  );
}

function MoviePlaybackCard() {
  const [prefs, changePrefs] = usePlayerPrefs();
  const volumePercent = Math.round(prefs.volume * 100);

  return (
    <section
      className="settings-card"
      id="moviePlaybackCard"
      aria-labelledby="moviePlaybackCardTitle"
    >
      <div className="settings-card-head">
        <div>
          <h2 className="settings-section-title" id="moviePlaybackCardTitle">
            Movie playback
          </h2>
          <p className="settings-section-sub">
            Defaults for every film and episode in My Movies. The player strip and arrow
            keys share these values.
          </p>
        </div>
      </div>

      <div className="settings-field">
        <span className="settings-label" id="movieSeekStepLabel">
          Seek step
        </span>
        <div
          className="provider-chips"
          id="movieSeekStepChips"
          role="group"
          aria-labelledby="movieSeekStepLabel"
        >
          {SEEK_STEPS.map((seconds) => (
            <button
              key={seconds}
              type="button"
              className="provider-chip"
              data-seek-step={seconds}
              aria-pressed={prefs.seekStep === seconds}
              onClick={() => changePrefs({ seekStep: seconds })}
            >
              {seconds} seconds
            </button>
          ))}
        </div>
        <p className="settings-hint">
          The « / » buttons and the left/right arrow keys skip by this step.
        </p>
      </div>

      <div className="settings-toggle">
        <div className="settings-toggle-copy">
          <span className="settings-label" id="movieAutoNextLabel">
            Auto-play the next episode
          </span>
          <p className="settings-hint">
            A TV series rolls straight into the following episode when one ends.
          </p>
        </div>
        <label className="settings-switch">
          <input
            type="checkbox"
            id="movieAutoNext"
            aria-labelledby="movieAutoNextLabel"
            checked={prefs.autoNext}
            onChange={(event) => changePrefs({ autoNext: event.target.checked })}
          />
          <span className="settings-switch-track" aria-hidden="true" />
        </label>
      </div>

      <div className="settings-field">
        <label className="settings-label" htmlFor="movieDefaultVolume">
          Default volume
        </label>
        <div className="settings-range-row">
          <input
            className="settings-range"
            id="movieDefaultVolume"
            type="range"
            min={0}
            max={100}
            step={5}
            value={volumePercent}
            aria-valuetext={`${volumePercent}%`}
            onChange={(event) => changePrefs({ volume: Number(event.target.value) / 100 })}
          />
          <output className="settings-range-value" id="movieDefaultVolumeValue">
            {volumePercent}%
          </output>
        </div>
        <p className="settings-hint">
          Every later film and episode opens at this level. The up/down arrow keys still
          nudge the running player.
        </p>
      </div>
    </section>
  );
}

function MusicPlaybackCard() {
  const volume = usePlayerValue((player) => player.volume);
  const rate = usePlayerValue((player) => player.rate);
  const volumePercent = Math.round(volume * 100);

  return (
    <section
      className="settings-card"
      id="musicPlaybackCard"
      aria-labelledby="musicPlaybackCardTitle"
    >
      <div className="settings-card-head">
        <div>
          <h2 className="settings-section-title" id="musicPlaybackCardTitle">
            Music playback
          </h2>
          <p className="settings-section-sub">
            The dock&apos;s volume and speed. Both stay where you leave them on the next
            launch.
          </p>
        </div>
      </div>

      <div className="settings-field">
        <label className="settings-label" htmlFor="musicDefaultVolume">
          Volume
        </label>
        <div className="settings-range-row">
          <input
            className="settings-range"
            id="musicDefaultVolume"
            type="range"
            min={0}
            max={100}
            step={5}
            value={volumePercent}
            aria-valuetext={`${volumePercent}%`}
            onChange={(event) => myMusicPlayer.setVolume(Number(event.target.value) / 100)}
          />
          <output
            className="settings-range-value"
            id="musicDefaultVolumeValue"
            htmlFor="musicDefaultVolume"
          >
            {volumePercent}%
          </output>
        </div>
        <p className="settings-hint">
          The same level as the dock&apos;s volume slider; mute stays a separate switch on
          the dock.
        </p>
      </div>

      <div className="settings-field">
        <span className="settings-label" id="musicRateLabel">
          Playback speed
        </span>
        <div
          className="provider-chips"
          id="musicRateChips"
          role="group"
          aria-labelledby="musicRateLabel"
        >
          {MUSIC_RATES.map((value) => (
            <button
              key={value}
              type="button"
              className="provider-chip"
              data-music-rate={value}
              aria-pressed={Math.abs(rate - value) < 0.001}
              onClick={() => myMusicPlayer.setRate(value)}
            >
              {value}×
            </button>
          ))}
        </div>
        <p className="settings-hint">
          The dock&apos;s speed selector uses the same value, so a change there shows up
          here too.
        </p>
      </div>
    </section>
  );
}

function EqualizerCard() {
  const eq = useEqualizer();
  const presets = Object.keys(EQ_PRESETS);

  return (
    <section className="settings-card" id="equalizerCard" aria-labelledby="equalizerCardTitle">
      <div className="settings-card-head">
        <div>
          <h2 className="settings-section-title" id="equalizerCardTitle">
            Equalizer
          </h2>
          <p className="settings-section-sub">
            Five peaking bands over the music player. Pick a preset or move one band to
            go custom.
          </p>
        </div>
      </div>

      <div className="settings-toggle">
        <div className="settings-toggle-copy">
          <span className="settings-label" id="settingEqEnabledLabel">
            Enable the equalizer
          </span>
          <p className="settings-hint">
            Applies to decoded Web Audio playback. Streaming formats (FLAC, WMA) play
            outside the graph, so band changes may not be audible there.
          </p>
        </div>
        <label className="settings-switch">
          <input
            type="checkbox"
            id="settingEqEnabled"
            aria-labelledby="settingEqEnabledLabel"
            checked={eq.enabled}
            onChange={(event) => setEqEnabled(event.target.checked)}
          />
          <span className="settings-switch-track" aria-hidden="true" />
        </label>
      </div>

      <div className="settings-field">
        <span className="settings-label" id="eqPresetLabel">
          Preset
        </span>
        <div
          className="provider-chips"
          id="eqPresetChips"
          role="group"
          aria-labelledby="eqPresetLabel"
        >
          {presets.map((name) => (
            <button
              key={name}
              type="button"
              className="provider-chip"
              data-eq-preset={name}
              aria-pressed={eq.preset === name}
              onClick={() => setEqPreset(name)}
            >
              {name === "LateNight" ? "Late night" : name}
            </button>
          ))}
          {eq.preset === "Custom" ? (
            <button
              type="button"
              className="provider-chip"
              data-eq-preset="Custom"
              aria-pressed="true"
              disabled
            >
              Custom
            </button>
          ) : null}
        </div>
      </div>

      <div className="settings-field">
        <span className="settings-label" id="eqBandsLabel">
          Bands
        </span>
        <div className="eq-band-list" role="group" aria-labelledby="eqBandsLabel">
          {EQ_BANDS.map((frequency, index) => {
            const gain = eq.gains[index] ?? 0;
            const label = frequency >= 1000 ? `${frequency / 1000} kHz` : `${frequency} Hz`;
            return (
              <div className="eq-band-row" key={frequency}>
                <label className="eq-band-label" htmlFor={`settingEqBand${frequency}`}>
                  {label}
                </label>
                <input
                  className="settings-range"
                  id={`settingEqBand${frequency}`}
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={gain}
                  aria-label={`${frequency} Hz gain`}
                  onChange={(event) => setEqBand(index, Number(event.target.value))}
                />
                <output className="settings-range-value">
                  {gain > 0 ? "+" : ""}
                  {gain} dB
                </output>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function VisualizerCard() {
  const viz = useVisualizerPrefs();

  return (
    <section className="settings-card" id="visualizerCard" aria-labelledby="visualizerCardTitle">
      <div className="settings-card-head">
        <div>
          <h2 className="settings-section-title" id="visualizerCardTitle">
            Visualizer
          </h2>
          <p className="settings-section-sub">
            What Now playing opens with, and whether the HUD sits over the stage.
          </p>
        </div>
      </div>

      <div className="settings-field">
        <span className="settings-label" id="visualizerModeLabel">
          Default mode
        </span>
        <div
          className="provider-chips"
          id="visualizerModeChips"
          role="group"
          aria-labelledby="visualizerModeLabel"
        >
          {VIZ_MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              className="provider-chip"
              data-viz-mode={item.id}
              aria-pressed={viz.mode === item.id}
              title={item.hint}
              onClick={() => setVisualizerMode(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="settings-hint">
          V on the Now playing stage cycles the modes too, and the last one sticks.
        </p>
      </div>

      <div className="settings-toggle">
        <div className="settings-toggle-copy">
          <span className="settings-label" id="visualizerHudLabel">
            Show the HUD on Now playing
          </span>
          <p className="settings-hint">
            The energy bar and bass/mid/treble readout in the corner of the stage.
          </p>
        </div>
        <label className="settings-switch">
          <input
            type="checkbox"
            id="visualizerHud"
            aria-labelledby="visualizerHudLabel"
            checked={viz.hud}
            onChange={(event) => setVisualizerHud(event.target.checked)}
          />
          <span className="settings-switch-track" aria-hidden="true" />
        </label>
      </div>
    </section>
  );
}

function MusicLibraryCard() {
  const local = useLocalLibrary();
  const count = local.tracks.length;

  const clear = async () => {
    if (
      !window.confirm("Remove every track from the local index? Files on disk are untouched.")
    ) {
      return;
    }
    await clearLocalFiles();
    myMusicPlayer.clearQueue();
  };

  return (
    <section
      className="settings-card"
      id="musicLibraryCard"
      aria-labelledby="musicLibraryCardTitle"
    >
      <div className="settings-card-head">
        <div>
          <h2 className="settings-section-title" id="musicLibraryCardTitle">
            Music library
          </h2>
          <p className="settings-section-sub">
            {count > 0
              ? `${count} track${count === 1 ? "" : "s"} indexed in local_song.`
              : "No files indexed yet: the bundled demo rows stand in."}{" "}
            Scanned folders are indexed once; picked files stay where they are, so the app
            never keeps a second copy.
          </p>
        </div>
      </div>

      <div className="settings-toggle-actions">
        <button
          type="button"
          className="settings-btn"
          id="settingsMusicImportFolder"
          onClick={() => void importMusicFolder()}
        >
          Import folder…
        </button>
        <button
          type="button"
          className="settings-btn"
          id="settingsMusicAddFiles"
          onClick={() => void importMusicFiles()}
        >
          Add files…
        </button>
        <button
          type="button"
          className="settings-btn"
          id="settingsMusicClear"
          disabled={count === 0}
          onClick={() => void clear()}
        >
          Clear library
        </button>
      </div>

      {local.error || local.progress ? (
        <p
          className={cn("settings-status", local.error && "is-error")}
          id="musicLibraryStatus"
          role="status"
          aria-live="polite"
        >
          {local.error ?? local.progress}
        </p>
      ) : null}
    </section>
  );
}

type SettingsTab = "general" | "movie" | "song" | "book" | "game";

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "movie", label: "Movie" },
  { id: "song", label: "Song" },
  { id: "book", label: "Book" },
  { id: "game", label: "Game" },
];

export function SettingsView({ hidden }: { hidden: boolean }) {
  const [tab, setTab] = useState<SettingsTab>("general");

  const onTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const current = SETTINGS_TABS.findIndex((item) => item.id === tab);
    let next = current;
    if (event.key === "ArrowLeft") next = (current - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
    if (event.key === "ArrowRight") next = (current + 1) % SETTINGS_TABS.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = SETTINGS_TABS.length - 1;
    const target = SETTINGS_TABS[next];
    if (target) {
      setTab(target.id);
      document.getElementById(`settingsTab-${target.id}`)?.focus();
    }
  };

  return (
    <section
      className={cn("settings-view", hidden && "hidden")}
      id="settingsView"
      aria-labelledby="settingsTitle"
    >
      <div className="settings-inner">
        <header className="settings-head">
          <h1 className="settings-title" id="settingsTitle">
            Settings
          </h1>
          <p className="settings-subtitle">
            How Van Gogh looks, plays films, music and books, steps aside for games, and
            turns a search into recommendations.
          </p>
        </header>

        <div
          className="settings-tabs"
          role="tablist"
          aria-label="Settings sections"
          onKeyDown={onTabKeyDown}
        >
          {SETTINGS_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              className={cn("settings-tab", tab === item.id && "is-active")}
              id={`settingsTab-${item.id}`}
              data-settings-tab={item.id}
              aria-controls={`settingsPanel-${item.id}`}
              aria-selected={tab === item.id}
              tabIndex={tab === item.id ? 0 : -1}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div
          className="settings-panel"
          id="settingsPanel-general"
          role="tabpanel"
          aria-labelledby="settingsTab-general"
          hidden={tab !== "general"}
        >
          <AppearanceCard />
          <BackgroundCard />
          <LlmForm />
          <AccountCard />
        </div>

        <div
          className="settings-panel"
          id="settingsPanel-movie"
          role="tabpanel"
          aria-labelledby="settingsTab-movie"
          hidden={tab !== "movie"}
        >
          <MoviePlaybackCard />
        </div>

        <div
          className="settings-panel"
          id="settingsPanel-song"
          role="tabpanel"
          aria-labelledby="settingsTab-song"
          hidden={tab !== "song"}
        >
          <MusicPlaybackCard />
          <PlaybackCard />
          <EqualizerCard />
          <VisualizerCard />
          <MusicLibraryCard />
        </div>

        <div
          className="settings-panel"
          id="settingsPanel-book"
          role="tabpanel"
          aria-labelledby="settingsTab-book"
          hidden={tab !== "book"}
        >
          <ReadingCard />
        </div>

        <div
          className="settings-panel"
          id="settingsPanel-game"
          role="tabpanel"
          aria-labelledby="settingsTab-game"
          hidden={tab !== "game"}
        >
          <HiatusCard />
        </div>
      </div>
    </section>
  );
}
